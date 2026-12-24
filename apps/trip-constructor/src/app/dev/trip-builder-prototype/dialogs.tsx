"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Download, FileUp, Trash2, X } from "lucide-react";
import { categories, eventSchema, parseImport, shortDate, type Issue, type Trip, type TripEvent } from "./model";
import s from "./prototype.module.css";

export function Modal({ title, children, close, editor = false }: { title: string; children: ReactNode; close: () => void; editor?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className={s.dialog} data-editor={editor || undefined} aria-labelledby="modal-title"
    onCancel={event => { event.preventDefault(); close(); }}>
    <header className={s.dialogHeader}><div><p className={s.eyebrow}>Маршрут</p><h2 id="modal-title">{title}</h2></div>
      <button className={s.icon} aria-label="Закрыть" onClick={close}><X size={21} /></button></header>
    {children}
  </dialog>;
}

const tabs = { basics: "Основное", location: "Место", price: "Стоимость", text: "Описание" } as const;
type Tab = keyof typeof tabs;
const tabByRule = {
  meeting: "location", pickup: "location", price: "price", coordinates: "location", description: "text", gap: "basics",
} as const;
const tabByField: Partial<Record<keyof TripEvent, Tab>> = {
  coordinates: "location", url: "location", amount: "price",
};
const fieldByRule = { meeting: "meeting", pickup: "meeting", price: "amount", coordinates: "latitude", description: "description", gap: "start" } as const;

export function EventEditor({ initial, issue, isNew, trip, close, save, remove }: {
  initial: TripEvent; issue?: Issue; isNew: boolean; trip: Trip; close: () => void; save: (event: TripEvent) => void; remove: () => void;
}) {
  const [values, setValues] = useState(initial);
  const [tab, setTab] = useState<Tab>(issue ? tabByRule[issue.rule] : "basics");
  const [lat, setLat] = useState(initial.coordinates?.[0].toString() ?? "");
  const [lng, setLng] = useState(initial.coordinates?.[1].toString() ?? "");
  const [price, setPrice] = useState(initial.amount?.toString() ?? "");
  const [error, setError] = useState<{ field: string; message: string }>();
  const [deleting, setDeleting] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (issue) form.current?.querySelector<HTMLElement>('[name="' + fieldByRule[issue.rule] + '"]')?.focus();
  }, [issue]);
  useEffect(() => {
    if (error) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [error]);
  function update<K extends keyof TripEvent>(name: K, value: TripEvent[K]) {
    setValues(current => ({ ...current, [name]: value }));
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const hasLat = Boolean(lat.trim()), hasLng = Boolean(lng.trim());
    if (hasLat !== hasLng || hasLat && (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng)) ||
      Math.abs(Number(lat)) > 90 || Math.abs(Number(lng)) > 180)) {
      setTab("location");
      setError({ field: hasLat && (!hasLng || Math.abs(Number(lng)) > 180 || !Number.isFinite(Number(lng))) ? "longitude" : "latitude",
        message: "Введите обе координаты в допустимых пределах: широта от −90 до 90, долгота от −180 до 180." });
      return;
    }
    if (values.lastDate && values.lastDate <= values.date) {
      setTab("basics"); setError({ field: "lastDate", message: "Дата выезда должна быть позже даты заезда." }); return;
    }
    if (initial.pending && !values.pending && !price.trim()) {
      setTab("price"); setError({ field: "amount", message: "Введите сумму перед подтверждением цены." }); return;
    }
    const result = eventSchema.safeParse({ ...values, amount: price.trim() ? Number(price) : null,
      coordinates: hasLat && hasLng ? [Number(lat), Number(lng)] : null });
    if (!result.success) {
      const problem = result.error.issues[0];
      const field = problem.path[0] as keyof TripEvent;
      setTab(tabByField[field] ?? "basics");
      setError({ field, message: field === "amount" ? "Введите сумму целым числом от 0 до 100 000 000 ₽." : problem.message });
      return;
    }
    save(result.data);
  }
  const field = (name: string, label: string, input: ReactNode) => <label className={s.field}>
    <span>{label}</span>{input}
    {error?.field === name && <small className={s.error} id="field-error" role="alert">{error.message}</small>}
  </label>;
  const invalid = (name: string) => ({
    "aria-invalid": error?.field === name || undefined,
    "aria-describedby": error?.field === name ? "field-error" : undefined,
  });
  const input = (name: "title" | "start" | "end" | "place" | "address" | "meeting" | "url", label: string, type = "text", required = false) =>
    field(name, label, <input name={name} type={type} required={required} value={values[name]} {...invalid(name)}
      onChange={event => update(name, event.target.value)} />);
  const text = (name: "description" | "notes", label: string) =>
    field(name, label, <textarea name={name} rows={4} value={values[name]} onChange={event => update(name, event.target.value)} />);
  return <Modal title={isNew ? "Новое событие" : initial.title} close={close} editor>
    <form className={s.editorForm} onSubmit={submit} ref={form} noValidate>
      <nav className={s.editorTabs} aria-label="Разделы редактора">
        {(Object.keys(tabs) as Tab[]).map(name => <button key={name} type="button" className={s.button}
          aria-pressed={tab === name} onClick={() => setTab(name)}>{tabs[name]}</button>)}
      </nav>
      <div className={s.dialogBody}>
        {issue && <p className={s.issueHint}>{issue.title}. {issue.why}</p>}
        {tab === "basics" && <>
          <p className={s.muted}>Поля со звёздочкой обязательны.</p>
          {input("title", "Название *", "text", true)}
          <div className={s.fieldGrid}>
            {field("category", "Категория *", <select name="category" value={values.category} onChange={event => {
              const category = event.target.value as TripEvent["category"];
              setValues(current => ({ ...current, category, lastDate: category === "stay" ? current.lastDate : null }));
            }}>{Object.entries(categories).map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select>)}
            {field("date", "День *", <select name="date" value={values.date} onChange={event => update("date", event.target.value)}>
              {trip.days.map(day => <option key={day.date} value={day.date}>{shortDate(day.date)} · {day.title}</option>)}</select>)}
            {input("start", values.lastDate ? "Время заезда *" : "Начало *", "time", true)}
            {input("end", values.lastDate ? "Время выезда *" : "Окончание *", "time", true)}
          </div>
          {values.category === "stay" && field("lastDate", "День выезда", <select value={values.lastDate ?? ""} {...invalid("lastDate")}
            onChange={event => update("lastDate", event.target.value || null)}>
            <option value="">В тот же день</option>
            {trip.days.filter(day => day.date > values.date || day.date === values.lastDate).map(day =>
              <option key={day.date} value={day.date}>{shortDate(day.date)}</option>)}
          </select>)}
        </>}
        {tab === "location" && <>
          {input("place", "Место")}{input("address", "Адрес")}
          {values.category !== "free" && input("meeting", values.category === "transfer" ? "Точка посадки" : "Место встречи")}
          <div className={s.fieldGrid}>
            {field("latitude", "Широта", <input name="latitude" inputMode="decimal" value={lat} {...invalid("latitude")} onChange={event => setLat(event.target.value)} />)}
            {field("longitude", "Долгота", <input name="longitude" inputMode="decimal" value={lng} {...invalid("longitude")} onChange={event => setLng(event.target.value)} />)}
          </div>
          {input("url", "Ссылка на место", "url")}
        </>}
        {tab === "price" && <>
          <p className={s.muted}>Цены в рублях. Сумма за проживание относится ко всему периоду.</p>
          {field("amount", "Стоимость, ₽", <input name="amount" type="number" step="1" min="0" inputMode="numeric"
            value={price} {...invalid("amount")} onChange={event => setPrice(event.target.value)} />)}
          {field("pricing", "Тип расчёта", <select value={values.pricing} onChange={event => update("pricing", event.target.value as TripEvent["pricing"])}>
            <option value="group">За группу</option><option value="person">За человека</option>
          </select>)}
          <label className={s.check}><input type="checkbox" checked={values.pending} onChange={event => update("pending", event.target.checked)} /> Стоимость ещё уточняется</label>
        </>}
        {tab === "text" && <>{text("description", "Описание для клиента")}{text("notes", "Внутренние заметки")}</>}
        {deleting && <div className={s.confirm}><p>Удалить событие из расписания?</p><div className={s.actions}>
          <button type="button" className={s.button} onClick={() => setDeleting(false)}>Оставить</button>
          <button type="button" className={s.danger} onClick={remove}>Подтвердить удаление</button>
        </div></div>}
      </div>
      <footer className={s.dialogFooter}>
        {!isNew && <button className={s.delete} type="button" aria-label="Удалить событие" onClick={() => setDeleting(true)}><Trash2 size={18} /> Удалить</button>}
        <button className={s.button} type="button" onClick={close}>Отмена</button>
        <button className={s.primary} type="submit">{isNew ? "Добавить" : "Сохранить"}</button>
      </footer>
    </form>
  </Modal>;
}

export function ImportDialog({ close, load, download }: {
  close: () => void; load: (trip?: Trip) => void; download: () => void;
}) {
  const [source, setSource] = useState("");
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  async function read(file?: File) {
    if (!file) return;
    setError(""); setReading(true); setFileName(""); setSource("");
    try {
      if (file.size > 2_000_000) throw new Error("Выберите файл меньше 2 МБ.");
      setSource(await file.text());
      setFileName(file.name);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Не удалось прочитать файл.");
    } finally { setReading(false); }
  }
  return <Modal title="Импорт и экспорт JSON" close={close}>
    <form className={s.editorForm} onSubmit={event => {
      event.preventDefault();
      try { load(parseImport(source)); }
      catch (error) { setError(error instanceof Error ? error.message : "Не удалось импортировать маршрут."); }
    }}>
      <div className={s.dialogBody}>
        <p>Импорт заменит текущий маршрут в этом браузере. Чтобы сохранить копию, сначала скачайте JSON.</p>
        <p className={s.muted}>Поддерживается формат JSON прототипа. Рабочий экспорт Travel Club имеет другую структуру.</p>
        <div className={s.actions}>
          <label className={s.fileButton}><FileUp size={18} /> {fileName || "Выбрать JSON-файл"}
            <input type="file" accept=".json,application/json" disabled={reading} onChange={event => void read(event.target.files?.[0])} />
          </label>
          <button className={s.button} type="button" onClick={download}><Download size={18} /> Скачать текущий JSON</button>
        </div>
        <label className={s.field}><span>Или вставьте JSON</span><textarea rows={7} value={source} disabled={reading}
          onChange={event => { setSource(event.target.value); setError(""); setFileName(""); }} spellCheck={false} /></label>
        {error && <p className={s.error} role="alert">{error}</p>}
      </div>
      <footer className={s.dialogFooter}><button className={s.button} type="button" onClick={() => load()}>Загрузить демо</button>
        <button className={s.primary} type="submit" disabled={reading || !source.trim()}>Импортировать</button></footer>
    </form>
  </Modal>;
}

export function ResetDialog({ close, reset }: { close: () => void; reset: () => void }) {
  return <Modal title="Сбросить демо?" close={close}>
    <div className={s.dialogBody}><p>Текущий маршрут заменится исходной поездкой «Весна в Киото». Локальные правки и замечания будут сброшены.</p></div>
    <footer className={s.dialogFooter}><button className={s.button} onClick={close}>Отмена</button>
      <button className={s.danger} onClick={reset}>Восстановить демо</button></footer>
  </Modal>;
}
