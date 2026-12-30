"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { ArrowDown, ArrowUp, CalendarDays, Map, MapPin, UsersRound } from "lucide-react";
import photos from "@shared/trip-photos.json";
import { clientColor } from "./client-style";
import s from "./trip.module.css";
import { firstMapDay, PracticalPlan, TripOverviewMap, TripResources } from "./practical-plan";

export interface PublicPlace { name: string; latitude: number; longitude: number }
export interface PublicItem {
  editor_id?: string;
  type: string;
  subtype?: string | null;
  title: string;
  description: string;
  location: string;
  departure_city: string;
  arrival_city: string;
  departure_label: string;
  arrival_label: string;
  start_time: string | null;
  end_time: string | null;
  end_date: string | null;
  departure_utc_offset_minutes: number | null;
  arrival_utc_offset_minutes: number | null;
  check_in: string | null;
  check_out: string | null;
  check_in_time: string | null;
  check_out_time: string | null;
  client_note: string;
  client_meeting_instructions?: string | null;
  client_icon?: string | null;
  client_icon_color?: string | null;
  client_text_color?: string | null;
  map_place?: PublicPlace | null;
  map_end_place?: PublicPlace | null;
  external_url?: string | null;
  map_url?: string | null;
  booking_url?: string | null;
  stages?: { title: string; start_time: string | null; end_time: string | null; notes: string }[];
  movement?: { mode: "drive" | "walk"; duration_seconds: number } | null;
}

export interface PublicDay {
  editor_id?: string;
  photo_id?: string | null;
  date: string;
  title: string;
  country: string;
  city: string;
  place: string;
  client_note: string;
  items: PublicItem[];
}

export interface PublicItinerary {
  media_revision?: string | null;
  overview_map?: { width: number; height: number; labels: string[] } | null;
  cover_photo_id?: string | null;
  client_title: string;
  start_date: string;
  end_date: string;
  participants: number;
  client_note: string;
  days: PublicDay[];
  general_items: PublicItem[];
  client_intro_color?: string | null;
  client_background?: string | null;
}

const dateFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const shortDateFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone: "UTC" });
const plural = new Intl.PluralRules("ru-RU");
function utc(value: string) { return new Date(`${value}T00:00:00Z`); }
function stableSpaces(value: string) { return value.replace(/[\u00a0\u202f]/g, " "); }
export function date(value: string) { return stableSpaces(dateFormat.format(utc(value))); }

function counted(n: number, one: string, few: string, many: string) {
  const form = plural.select(n);
  return `${n} ${form === "one" ? one : form === "few" ? few : many}`;
}

function photoFor(id?: string | null, photoBase?: string, mediaRevision?: string | null) {
  if (id && Object.hasOwn(photos, id)) return { ...photos[id as keyof typeof photos], uploaded: false };
  if (id && photoBase && /^upload-[0-9a-f]{32}$/.test(id)) return { src: `${photoBase}/${id}${mediaRevision ? `?revision=${encodeURIComponent(mediaRevision)}` : ""}`, alt: "Фотография дня", credit: "", uploaded: true };
  return null;
}

function TripPhoto({ photo, cover = false, onError, editorId }: { photo: NonNullable<ReturnType<typeof photoFor>>; cover?: boolean; onError?: () => void; editorId?: string }) {
  return <figure className={cover ? s.coverPhoto : s.dayPhoto} data-editor-field={editorId ? "photo" : undefined} data-editor-id={editorId} tabIndex={editorId ? 0 : undefined} role={editorId ? "button" : undefined} aria-label={editorId ? "Изменить фото дня" : undefined}>
    <div className={s.imageFrame}>
      <Image src={photo.src} alt={photo.alt} fill preload={cover}
        unoptimized={photo.uploaded} onError={onError} sizes={cover ? "(max-width: 720px) 100vw, 52vw" : "(max-width: 720px) 100vw, 44vw"} />
    </div>
    {photo.credit && (cover || !photo.credit.endsWith(" / Pexels")) && <figcaption>{photo.credit}</figcaption>}
  </figure>;
}

export function localTime(time: string | null, offset: number | null) {
  if (!time) return "";
  const clock = time.slice(0, 5);
  if (offset == null) return clock;
  const minutes = Math.abs(offset);
  const hoursPart = String(Math.floor(minutes / 60)).padStart(2, "0");
  const minutesPart = String(minutes % 60).padStart(2, "0");
  return `${clock} UTC${offset < 0 ? "−" : "+"}${hoursPart}:${minutesPart}`;
}

export function changesUtcOffset(item: PublicItem) {
  const { departure_utc_offset_minutes: departure, arrival_utc_offset_minutes: arrival } = item;
  return departure != null && arrival != null && departure !== arrival;
}

export function schedule(item: PublicItem, day?: string) {
  if (item.type === "hotel" && (item.check_in || item.check_out)) {
    const sameYear = item.check_in && item.check_out && item.check_in.slice(0, 4) === item.check_out.slice(0, 4);
    const formatStay = (day: string, time: string | null) => [
      sameYear ? stableSpaces(shortDateFormat.format(utc(day))) : date(day),
      localTime(time, null),
    ].filter(Boolean).join(", ");
    return [
      item.check_in && `Заезд ${formatStay(item.check_in, item.check_in_time)}`,
      item.check_out && `Выезд ${formatStay(item.check_out, item.check_out_time)}`,
    ].filter(Boolean).join(" · ");
  }
  const showOffset = changesUtcOffset(item);
  const arrival = [item.end_date && item.end_date !== day ? date(item.end_date) : "", localTime(item.end_time, showOffset ? item.arrival_utc_offset_minutes : null)].filter(Boolean).join(" ");
  return [localTime(item.start_time, showOffset ? item.departure_utc_offset_minutes : null), arrival].filter(Boolean).join(" — ");
}

export function transportRoute(item: PublicItem) {
  const flight = item.type === "flight";
  if (!flight && item.type !== "transfer" && item.type !== "train_bus" && item.type !== "rental") return "";

  const departure = flight ? item.departure_city : item.departure_label;
  const arrival = flight ? item.arrival_city : item.arrival_label;
  if (departure && arrival) return `${departure} → ${arrival}`;
  if (departure) return `Отправление: ${departure}`;
  if (arrival) return `Прибытие: ${arrival}`;
  return "";
}

function Items({ items, day }: { items: PublicItem[]; day?: string }) {
  return <ol className={s.items}>{items.map((item, index) => {
    const timing = schedule(item, day);
    const route = transportRoute(item);
    const location = item.type === "flight" ? "" : item.location;
    return <li key={index}>
      <h4>{item.title}</h4>
      {item.description && <p style={clientColor(item.client_text_color) ? { color: clientColor(item.client_text_color)!.ink } : undefined}>{item.description}</p>}
      {route && <p>{route}</p>}
      {timing && <p className={s.detail}>{timing}</p>}
      {location && <p>{location}</p>}
      {item.client_note && <p className={s.note}>{item.client_note}</p>}
      {item.client_meeting_instructions?.trim() && <p><strong>Встреча: </strong>{item.client_meeting_instructions}</p>}
    </li>;
  })}</ol>;
}

export function ItineraryUnavailable() {
  return <section className={s.status}>
    <h1>Программа временно недоступна</h1>
    <p>Обновите страницу через несколько минут.</p>
  </section>;
}

function DayChapter({ day, number, photoBase, mediaRevision, photoEditorReady }: { day: PublicDay; number: number; photoBase?: string; mediaRevision?: string | null; photoEditorReady: boolean }) {
  const photo = photoFor(day.photo_id, photoBase, mediaRevision);
  const title = day.title == null ? day.city?.trim() || day.place?.trim() || "Программа дня" : day.title.trim();
  return <section id={`overview-day-${day.date}`} className={s.day} aria-label={`День ${number}`}>
    <div className={s.chapterBody}>
      {photo ? <TripPhoto photo={photo} editorId={day.editor_id} /> : day.editor_id
        ? <button type="button" disabled={!photoEditorReady} className={`${s.dayPhoto} ${s.dayPhotoPlaceholder}`} data-editor-field="photo" data-editor-id={day.editor_id} aria-label={`Выбрать фото дня ${number}`} />
        : <div className={`${s.dayPhoto} ${s.dayPhotoPlaceholder}`} aria-hidden="true" />}
      <div className={s.chapterIntro}>
        <div className={s.overviewDayHead}>
          <b>День {String(number).padStart(2, "0")}</b>
          <time dateTime={day.date}>{date(day.date)}</time>
        </div>
        {(title || day.editor_id) && <h3>{day.editor_id ? <button type="button" className={s.editorText} data-editor-field="day-title" data-editor-id={day.editor_id}>{title || "Добавить название"}</button> : title}</h3>}
        {(day.client_note?.trim() || day.editor_id) && <p tabIndex={day.editor_id ? 0 : undefined} role={day.editor_id ? "button" : undefined} className={s.dayNote} data-editor-field={day.editor_id ? "day-note" : undefined} data-editor-id={day.editor_id}>{day.client_note || "Добавить описание дня"}</p>}
      </div>
    </div>
  </section>;
}

function OverviewMap({ map, src, onError }: { map: NonNullable<PublicItinerary["overview_map"]>; src: string; onError: () => void }) {
  const labels = map.labels.join(" — ");
  return <figure className={s.overviewMap}>
    <Image src={src} alt={labels ? `Карта маршрута: ${labels}` : "Карта маршрута путешествия"}
      width={map.width} height={map.height} unoptimized onError={onError} />
    {labels && <figcaption>{labels}</figcaption>}
  </figure>;
}

export function TripItinerary({ trip, photoBase, overviewMapSrc, editing = false, photoEditorReady = false }: { trip: PublicItinerary; photoBase?: string; overviewMapSrc?: string; editing?: boolean; photoEditorReady?: boolean }) {
  const [mode, setMode] = useState<"overview" | "practical">("overview");
  const [activeDay, setActiveDay] = useState<string | null>(null);
  const [compact, setCompact] = useState(false);
  const modesRef = useRef<HTMLDivElement>(null);
  const modeTarget = useRef<string | null>(null);
  const [mapFailed, setMapFailed] = useState(false);
  const [failedCoverId, setFailedCoverId] = useState<string | null>(null);
  const mapRequested = useRef(false);
  const overviewTarget = useRef<string | null>(null);
  const mapDay = firstMapDay(trip);
  useEffect(() => {
    if (modeTarget.current) {
      document.getElementById(`${mode}-day-${modeTarget.current}`)?.scrollIntoView?.();
      modeTarget.current = null;
    }
    if (mode === "overview" && overviewTarget.current) {
      document.getElementById(overviewTarget.current)?.scrollIntoView?.();
      overviewTarget.current = null;
    }
    if (mode === "practical" && mapRequested.current) {
      document.getElementById("practical-map")?.scrollIntoView?.();
      mapRequested.current = false;
    }
  }, [mode]);
  useEffect(() => {
    const updateActiveDay = () => {
      setCompact((modesRef.current?.getBoundingClientRect().top ?? 1) <= 0);
      const threshold = (document.querySelector(`.${s.modes}`)?.getBoundingClientRect().bottom ?? 0) + 32;
      const sections = trip.days.map(day => document.getElementById(`${mode}-day-${day.date}`));
      const current = sections.findLastIndex(section => section && section.getBoundingClientRect().top <= threshold);
      setActiveDay(current >= 0 ? trip.days[current].date : null);
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const scheduleUpdate = () => {
      if (timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        updateActiveDay();
      }, 100);
    };
    updateActiveDay();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
    };
  }, [mode, trip.days]);
  const start = utc(trip.start_date);
  const end = utc(trip.end_date);
  const duration = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
  const hasPlaces = trip.days.some(day => day.city?.trim() || day.place?.trim());
  const places = trip.days.map(day => day.city?.trim() || day.place?.trim() || day.country?.trim() || "")
    .filter((place, index, all) => place && place !== all[index - 1]);
  const countries = hasPlaces ? [...new Set(trip.days.map(day => day.country?.trim()).filter(Boolean))] : [];
  const overviewMap = !mapFailed && overviewMapSrc && trip.overview_map;
  const hasGeography = Boolean(places.length || countries.length || overviewMap || mapDay !== null);
  const photo = trip.cover_photo_id !== failedCoverId && photoFor(trip.cover_photo_id, photoBase, trip.media_revision);
  const note = trip.client_note?.trim() || "";
  const [firstParagraph, ...rest] = note.split(/\r?\n\s*\r?\n/);
  const shorten = firstParagraph.length > 240;
  const intro = shorten ? firstParagraph.slice(0, 239).replace(/\s+\S*$/u, "").trimEnd() + "…" : firstParagraph;
  const about = shorten ? note : rest.join("\n\n");
  const introColor = clientColor(trip.client_intro_color);
  const background = clientColor(trip.client_background);
  function changeMode(next: "overview" | "practical") {
    if (next === mode) return;
    modeTarget.current = activeDay;
    setMode(next);
  }
  return <article id="overview" className={s.itinerary} style={background ? { backgroundColor: background.paper } : undefined}>
    <div className={s.tripBrand}><span className={s.brandImage} aria-label="Travel Club" /><span>Маршрут путешествия</span></div>
    <header className={s.cover} data-photo={Boolean(photo)}>
      <div className={s.coverCopy}>
        <h1>{editing ? <button type="button" className={s.editorText} data-editor-field="trip-title">{trip.client_title?.trim() || "Ваше путешествие"}</button> : trip.client_title?.trim() || "Ваше путешествие"}</h1>
        {(intro || editing) && <p tabIndex={editing ? 0 : undefined} role={editing ? "button" : undefined} data-editor-field={editing ? "trip-note" : undefined} className={s.intro} style={introColor ? { color: introColor.ink, backgroundColor: introColor.paper } : undefined}>{intro || "Добавить вступление"}</p>}
        <div className={s.coverFacts}>
          <p className={s.range}><CalendarDays aria-hidden="true" />{stableSpaces(dateFormat.formatRange(start, end))}</p>
          <div className={s.numbers}>
            <span>{counted(duration, "день", "дня", "дней")}</span>
            <span><UsersRound aria-hidden="true" />{counted(trip.participants, "участник", "участника", "участников")}</span>
          </div>
        </div>
        <nav className={s.coverLinks} aria-label="Разделы путеводителя">
          <a className={s.coverAction} href="#about" onClick={event => { if (mode === "practical") { event.preventDefault(); overviewTarget.current = event.currentTarget.hash.slice(1); setMode("overview"); } }}>О путешествии</a>
          <a className={s.coverAction} href="#programme" onClick={event => { if (mode === "practical") { event.preventDefault(); overviewTarget.current = event.currentTarget.hash.slice(1); setMode("overview"); } }}>Программа по дням <ArrowDown aria-hidden="true" /></a>
        </nav>
      </div>
      {editing && <button type="button" className={s.editorCover} data-editor-field="cover">Изменить обложку</button>}
      {photo ? <TripPhoto photo={photo} cover onError={() => setFailedCoverId(trip.cover_photo_id ?? null)} /> : <div className={s.calendar} aria-hidden="true">
        <span className={s.calendarYear}>{start.getUTCFullYear()}</span>
        <span className={s.calendarDate}>{String(start.getUTCDate()).padStart(2, "0")}</span>
        <span className={s.calendarMonth}>{dateFormat.formatToParts(start).find(part => part.type === "month")?.value}</span>
      </div>}
    </header>
    <div ref={modesRef} className={s.modes} data-compact={compact}>
      <div className={s.modeControls}>
        <a className={s.stickyLogo} href="#overview" aria-label="Travel Club, к началу маршрута"><span className={s.brandImage} aria-hidden="true" /></a>
        <nav className={s.modeButtons} aria-label="Режим просмотра">
          <button type="button" aria-label="Обзор поездки" aria-current={mode === "overview" ? "page" : undefined} onClick={() => changeMode("overview")}>Обзор</button>
          <button type="button" aria-label="Практический план" aria-current={mode === "practical" ? "page" : undefined} onClick={() => changeMode("practical")}><span className={s.planLabel} aria-hidden="true"><span>Практический план</span><span>План</span></span></button>
        </nav>
      </div>
      {trip.days.length > 0 && <nav className={s.dayNavigation} aria-label="Переход к дню">{trip.days.map((day, index) => <a key={day.date} href={`#${mode}-day-${day.date}`} aria-label={`День ${index + 1}`} aria-current={activeDay === day.date ? "location" : undefined} onClick={() => setActiveDay(day.date)}>{String(index + 1).padStart(2, "0")}</a>)}</nav>}
    </div>
    {mode === "practical" ? <PracticalPlan trip={trip} /> : <>
    <section id="about" className={s.about} data-geography={hasGeography}>
      <div>
        <h2>О путешествии</h2>
        {about && <p className={s.aboutCopy} style={introColor ? { color: introColor.ink } : undefined} tabIndex={editing ? 0 : undefined} role={editing ? "button" : undefined} data-editor-field={editing ? "trip-note" : undefined}>{about}</p>}
        {!places.length && !countries.length && !note && <p className={s.aboutCopy}>Описание путешествия пока не добавлено.</p>}
      </div>
      {hasGeography && <div className={s.geography}>
        <h3>География путешествия</h3>
        {mapDay === null && !overviewMap && countries.length > 0 && <p className={s.countries}>{countries.join(places.length ? " · " : " — ")}</p>}
        {mapDay === null && !overviewMap && places.length > 0 && <p className={s.destinations}>{places.join(" — ")}</p>}
        {overviewMap && <OverviewMap map={overviewMap} src={overviewMapSrc} onError={() => setMapFailed(true)} />}
        {!overviewMap && mapDay !== null && <TripOverviewMap trip={trip} />}
        {mapDay !== null && <button type="button" className={s.textAction} onClick={() => { mapRequested.current = true; setMode("practical"); }}><MapPin aria-hidden="true" />Подробная карта</button>}
      </div>}
    </section>
    <section id="programme" className={s.programme}>
      <h2>Программа по дням</h2>
      {trip.days.map((day, index) => <DayChapter key={day.date} day={day} number={index + 1} photoBase={photoBase} mediaRevision={trip.media_revision} photoEditorReady={photoEditorReady} />)}
      {!trip.days.length && <p className={s.empty}>Программа по дням пока не заполнена.</p>}
      {trip.general_items.length > 0 && <section className={s.general}><h3>В течение поездки</h3><Items items={trip.general_items} /></section>}
    </section>
    </>}
    <TripResources trip={trip} />
    <div className={s.end}>{mode === "overview" && <button type="button" className={s.primaryAction} onClick={() => setMode("practical")}><Map aria-hidden="true" />Открыть практический план</button>}<a href="#overview">К началу <ArrowUp aria-hidden="true" /></a></div>
  </article>;
}
