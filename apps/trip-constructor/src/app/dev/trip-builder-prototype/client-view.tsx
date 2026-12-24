"use client";

import Image from "next/image";
import { ArrowLeft, BedDouble, Camera, Check, Eye, Footprints, ImagePlus, Landmark, MapPin, Pencil, Settings2, Sun, TrainFront, Utensils, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Modal } from "./dialogs";
import { clientColors, emptyClient, schedule, shortDate, stays, timeRange, tripDates, weekday, type ClientColor, type ClientIcon, type Trip, type TripEvent } from "./model";
import { Brand } from "./work-sections";
import s from "./prototype.module.css";

const icons = {
  pin: [MapPin, "Место"], bed: [BedDouble, "Отель"], train: [TrainFront, "Транспорт"],
  meal: [Utensils, "Еда"], museum: [Landmark, "Культура"], walk: [Footprints, "Прогулка"],
  sun: [Sun, "Свободное время"], camera: [Camera, "Фото"],
} as const;
const categoryIcon = { stay: "bed", transfer: "train", food: "meal", culture: "museum", walk: "walk", free: "sun" } as const;
type Style = NonNullable<TripEvent["clientStyle"]>;
type TextDraft = { event?: TripEvent; text: string; color: ClientColor };

async function prepareCover(file: File) {
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1500 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Не удалось обработать фото");
    context.fillStyle = "#fffdf8";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [.86, .68, .48]) {
      const cover = canvas.toDataURL("image/jpeg", quality);
      if (cover.length <= 700_000) return cover;
    }
    throw new Error("Слишком большое фото");
  } finally { image.close(); }
}

function Colors({ label, value, choose, paper = false }: {
  label: string; value: ClientColor; choose: (value: ClientColor) => void; paper?: boolean;
}) {
  return <fieldset className={s.palette}><legend>{label}</legend>
    <div>{(Object.keys(clientColors) as ClientColor[]).map(color => <button key={color} type="button"
      aria-pressed={value === color} aria-label={clientColors[color].label} title={clientColors[color].label}
      style={{ backgroundColor: paper ? clientColors[color].paper : clientColors[color].ink,
        color: paper ? clientColors[color].ink : "white" }} onClick={() => choose(color)}>
      {value === color && <Check size={17} />}
    </button>)}</div>
  </fieldset>;
}

function EventIcon({ event, edit }: { event: TripEvent; edit?: (style: Style) => void }) {
  const icon = event.clientStyle?.icon ?? categoryIcon[event.category];
  const color = event.clientStyle?.iconColor ?? "forest";
  const Icon = icons[icon][0];
  const [draft, setDraft] = useState<{ icon: ClientIcon; color: ClientColor; above: boolean }>();
  const open = Boolean(draft);
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !anchor.current?.contains(event.target)) setDraft(undefined);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  const tileColor = { backgroundColor: clientColors[color].paper, color: clientColors[color].ink };
  if (!edit) return <span className={s.clientIcon} style={tileColor}><Icon size={20} aria-hidden /></span>;
  function close() { setDraft(undefined); trigger.current?.focus(); }
  return <div className={s.iconAnchor} ref={anchor} onKeyDown={event => {
    if (event.key === "Escape" && draft) { event.stopPropagation(); close(); }
  }}>
    <button className={s.clientIcon} style={tileColor} ref={trigger} aria-expanded={Boolean(draft)}
      aria-label={`Изменить иконку: ${event.title}`} onClick={input => {
        const { bottom, top } = input.currentTarget.getBoundingClientRect();
        setDraft(draft ? undefined : { icon, color, above: window.innerHeight - bottom < 260 && top > 260 });
      }}><Icon size={20} aria-hidden /></button>
    {draft && <div className={s.iconPopover} data-above={draft.above} role="group" aria-label="Иконка события">
      <div className={s.iconChoices}>
        {(Object.keys(icons) as ClientIcon[]).map(key => {
          const [Choice, label] = icons[key];
          return <button key={key} type="button" className={s.icon} aria-label={label} title={label}
            aria-pressed={key === draft.icon} onClick={() => setDraft({ ...draft, icon: key })}><Choice size={18} /></button>;
        })}
      </div>
      <Colors label="Цвет иконки" value={draft.color} choose={value => setDraft({ ...draft, color: value })} />
      <div className={s.editorActions}>
        <button className={s.icon} aria-label="Закрыть выбор иконки" onClick={close}><X size={18} /></button>
        <button className={s.primary} aria-label="Сохранить иконку" title="Сохранить иконку"
          onClick={() => { edit({ ...event.clientStyle, icon: draft.icon, iconColor: draft.color }); close(); }}><Check size={19} /></button>
      </div>
    </div>}
  </div>;
}

export function ClientView({ trip, editing, toggle, back, update, status }: {
  trip: Trip; editing: boolean; toggle: () => void; back: () => void;
  update: (apply: (trip: Trip) => Trip) => void; status: string;
}) {
  const client = trip.client ?? emptyClient;
  const [text, setText] = useState<TextDraft>();
  const [background, setBackground] = useState<ClientColor>();
  const [photoError, setPhotoError] = useState("");
  const uploadInput = useRef<HTMLInputElement>(null);
  const uploadVersion = useRef(0);

  function updateEvent(id: string, patch: (event: TripEvent) => TripEvent) {
    update(current => ({ ...current, events: current.events.map(event => event.id === id ? patch(event) : event) }));
  }
  async function upload(file?: File) {
    if (!file) return;
    const version = ++uploadVersion.current;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 20_000_000) {
      setPhotoError("Выберите JPG, PNG или WebP до 20 МБ.");
      return;
    }
    setPhotoError("");
    try {
      const cover = await prepareCover(file);
      if (version !== uploadVersion.current) return;
      update(current => ({ ...current, client: { ...(current.client ?? emptyClient), cover } }));
    } catch {
      if (version === uploadVersion.current) setPhotoError("Не удалось обработать фото. Попробуйте другое изображение.");
    }
  }

  function description(value: string, color: ClientColor, label: string, event?: TripEvent) {
    const style = { color: clientColors[color].ink };
    if (!editing) return value ? <p className={s.clientDescription} style={style}>{value}</p> : null;
    return <button className={s.inlineEdit} style={style} aria-label={label}
      onClick={() => setText({ event, text: value, color })}>{value || "Добавить описание"}<Pencil size={14} aria-hidden /></button>;
  }

  function eventCard(event: TripEvent, time: string, showDescription: boolean) {
    const location = [...new Set([event.place, event.address, event.meeting].filter(Boolean))].join(" · ");
    return <article key={event.id} className={s.clientEvent}>
      <time>{time}</time>
      <EventIcon event={event} edit={editing ? style => updateEvent(event.id, current => ({ ...current, clientStyle: style })) : undefined} />
      <div><h3>{event.title}</h3>
        {location && showDescription && <p className={s.muted}>{location}</p>}
        {showDescription && description(event.description, event.clientStyle?.textColor ?? "navy", `Изменить описание: ${event.title}`, event)}
      </div>
    </article>;
  }

  const cover = client.cover && <Image className={s.cover} src={client.cover} width={1100} height={480} alt="" unoptimized />;
  return <main className={s.clientPage} style={{ backgroundColor: clientColors[client.background ?? "cream"].paper }}>
    <div className={s.client}>
      <header className={s.clientTop}>
        <Brand />
        <div className={s.editorActions}>
          {editing && <span className={s.saveState} role="status">{status}</span>}
          {editing && <button className={s.icon} title="Настройки страницы" aria-label="Настройки страницы"
            onClick={() => setBackground(client.background ?? "cream")}><Settings2 size={19} /></button>}
          <button className={s.icon} onClick={toggle} title={editing ? "Как видит клиент" : "Редактировать"}
            aria-label={editing ? "Как видит клиент" : "Редактировать"}>{editing ? <Eye size={19} /> : <Pencil size={19} />}</button>
          <button className={s.icon} onClick={back} title="К маршруту" aria-label="К маршруту"><ArrowLeft size={19} /></button>
        </div>
      </header>
      {editing ? <div className={s.coverEditor}>
        <input ref={uploadInput} type="file" accept="image/jpeg,image/png,image/webp" aria-label="Фото обложки" hidden
          onChange={event => { void upload(event.target.files?.[0]); event.target.value = ""; }} />
        <button className={cover ? s.coverTarget : s.button} aria-label={cover ? "Заменить обложку" : "Добавить обложку"}
          onClick={() => uploadInput.current?.click()}>{cover || <><ImagePlus size={19} /> Добавить обложку</>}</button>
        {cover && <button className={`${s.icon} ${s.coverRemove}`} aria-label="Убрать обложку"
          onClick={() => {
            uploadVersion.current += 1;
            setPhotoError("");
            update(current => ({ ...current, client: { ...(current.client ?? emptyClient), cover: "" } }));
          }}><X size={18} /></button>}
        {photoError && <p role="alert">{photoError}</p>}
      </div> : cover}
      <div className={s.clientHero}>
        <p className={s.eyebrow}>{trip.destination}</p><h1>{trip.title}</h1>
        <p>{tripDates(trip)} · {trip.participants} чел.</p>
        {description(client.intro, client.introColor ?? "navy", "Изменить вступление")}
      </div>
      {trip.days.map((day, index) => <section key={day.date} className={s.clientDay}>
        <p className={s.eyebrow}>День {index + 1} · {shortDate(day.date)} · {weekday(day.date)}</p><h2>{day.title}</h2>
        {stays(trip, day.date).map(event => {
          const arrival = day.date === event.date;
          return eventCard(event, arrival ? `Заезд ${event.start}` : day.date === event.lastDate ? `Выезд ${event.end}` : "Проживание", arrival);
        })}
        {schedule(trip, day.date).map(event => eventCard(event, timeRange(event), true))}
        {!schedule(trip, day.date).length && <p className={s.muted}>Свободное время.</p>}
      </section>)}
      {text && <Modal title={text.event ? text.event.title : "Вступление"} close={() => setText(undefined)}>
        <form className={s.pageEditForm} onSubmit={event => {
          event.preventDefault();
          if (text.event) updateEvent(text.event.id, current => ({
            ...current, description: text.text, clientStyle: { ...current.clientStyle, textColor: text.color },
          }));
          else update(current => ({ ...current, client: { ...(current.client ?? emptyClient), intro: text.text, introColor: text.color } }));
          setText(undefined);
        }}>
          <textarea aria-label="Текст" autoFocus rows={6} value={text.text} maxLength={text.event ? 10000 : 4000}
            style={{ color: clientColors[text.color].ink }} onChange={event => setText({ ...text, text: event.target.value })} />
          <Colors label="Цвет текста" value={text.color} choose={color => setText({ ...text, color })} />
          <div className={s.editorActions}><button type="submit" className={s.primary} title="Сохранить и применить"
            aria-label="Сохранить и применить"><Check size={20} /></button></div>
        </form>
      </Modal>}
      {background && <Modal title="Настройки страницы" close={() => setBackground(undefined)}>
        <div className={s.pageEditForm}>
          <Colors label="Цвет фона" value={background} choose={setBackground} paper />
          <div className={s.editorActions}><button className={s.primary} title="Применить фон" aria-label="Применить фон" onClick={() => {
            update(current => ({ ...current, client: { ...(current.client ?? emptyClient), background } }));
            setBackground(undefined);
          }}><Check size={20} /></button></div>
        </div>
      </Modal>}
    </div>
  </main>;
}
