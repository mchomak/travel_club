"use client";

import Image from "next/image";
import { useState, type FormEvent } from "react";
import { ArrowUpRight, Eye, Plus, Trash2 } from "lucide-react";
import { categories, cost, emptyClient, emptyWork, money, shortDate, total, type Trip, type TripEvent } from "./model";
import s from "./prototype.module.css";

type Work = NonNullable<Trip["work"]>;
type Client = NonNullable<Trip["client"]>;

export function Brand() {
  return <Image src="/prototype-travel-club.svg" width={84} height={40} alt="Travel Club" />;
}

export function WorkView({ trip, change }: { trip: Trip; change: (work: Work) => void }) {
  const work = trip.work ?? emptyWork;
  const [task, setTask] = useState("");

  function addTask(event: FormEvent) {
    event.preventDefault();
    if (!task.trim() || work.tasks.length >= 60) return;
    change({ ...work, tasks: [...work.tasks, { id: crypto.randomUUID(), text: task.trim(), done: false }] });
    setTask("");
  }

  return <section className={s.sectionStack}>
    <div className={s.sectionHead}><h2>Заметки, дела и контакты</h2></div>
    <div className={s.splitPanels}>
      <label className={s.panel}><strong>Общая заметка</strong>
        <textarea rows={9} maxLength={8000} value={work.note} placeholder="Что важно помнить о поездке?"
          onChange={event => change({ ...work, note: event.target.value })} />
      </label>
      <section className={s.panel} aria-labelledby="work-tasks">
        <h3 id="work-tasks">Список дел <small>{work.tasks.filter(item => item.done).length} из {work.tasks.length}</small></h3>
        <form className={s.inlineForm} onSubmit={addTask}>
          <input aria-label="Новое дело" maxLength={300} value={task} onChange={event => setTask(event.target.value)} placeholder="Например, написать гиду" />
          <button className={s.button} disabled={!task.trim() || work.tasks.length >= 60}><Plus size={16} /> Добавить</button>
        </form>
        {work.tasks.map(item => <div key={item.id} className={s.taskRow}>
          <input type="checkbox" checked={item.done} aria-label={`Отметить: ${item.text}`}
            onChange={event => change({ ...work, tasks: work.tasks.map(row => row.id === item.id ? { ...row, done: event.target.checked } : row) })} />
          <input aria-label="Текст дела" maxLength={300} value={item.text} onChange={event => change({
            ...work, tasks: work.tasks.map(row => row.id === item.id ? { ...row, text: event.target.value } : row),
          })} />
          <button className={s.icon} aria-label={`Удалить дело: ${item.text}`}
            onClick={() => change({ ...work, tasks: work.tasks.filter(row => row.id !== item.id) })}><Trash2 size={16} /></button>
        </div>)}
      </section>
    </div>
    <section className={s.panel} aria-labelledby="work-contacts">
      <div className={s.panelHead}><h3 id="work-contacts">Контакты</h3>
        <button className={s.button} disabled={work.contacts.length >= 40}
          onClick={() => change({ ...work, contacts: [...work.contacts, { id: crypto.randomUUID(), name: "", role: "", details: "" }] })}>
          <Plus size={16} /> Добавить контакт
        </button>
      </div>
      {work.contacts.length === 0 && <p className={s.muted}>Добавьте водителя, гида или местного организатора.</p>}
      {work.contacts.map(contact => <div key={contact.id} className={s.contactRow}>
        {([["name", "Имя"], ["role", "Роль"], ["details", "Телефон, почта или мессенджер"]] as const).map(([field, label]) =>
          <label key={field}>{label}<input maxLength={field === "details" ? 300 : 120} value={contact[field]}
            onChange={event => change({ ...work, contacts: work.contacts.map(row => row.id === contact.id ? { ...row, [field]: event.target.value } : row) })} /></label>)}
        <button className={s.icon} aria-label={`Удалить контакт ${contact.name}`}
          onClick={() => change({ ...work, contacts: work.contacts.filter(row => row.id !== contact.id) })}><Trash2 size={16} /></button>
      </div>)}
    </section>
  </section>;
}

export function ClientEdition({ trip, change, describe, preview }: {
  trip: Trip; change: (client: Client) => void; describe: (id: string, value: string) => void; preview: () => void;
}) {
  const client = trip.client ?? emptyClient;
  const [coverError, setCoverError] = useState("");

  async function upload(file?: File) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 500_000) {
      setCoverError("Выберите JPG, PNG или WebP размером до 500 КБ.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        change({ ...client, cover: reader.result });
        setCoverError("");
      }
    };
    reader.onerror = () => setCoverError("Не удалось открыть изображение.");
    reader.readAsDataURL(file);
  }

  return <section className={s.sectionStack}>
    <div className={s.sectionHead}><h2>Клиентская редакция</h2>
      <div className={s.segmented}><button aria-pressed="true">Редактировать</button><button onClick={preview}><Eye size={16} /> Как видит клиент</button></div>
    </div>
    <div className={s.splitPanels}>
      <section className={s.panel}>
        <h3>Обложка</h3>
        {client.cover && <Image className={s.cover} src={client.cover} width={1100} height={480} alt="Обложка поездки" unoptimized />}
        <input aria-label="Фото обложки" type="file" accept="image/jpeg,image/png,image/webp"
          onChange={event => { void upload(event.target.files?.[0]); event.target.value = ""; }} />
        {client.cover && <button className={s.button} onClick={() => change({ ...client, cover: "" })}>Убрать фото</button>}
        {coverError && <p role="alert">{coverError}</p>}
      </section>
      <label className={s.panel}><strong>Вступление</strong>
        <textarea rows={6} maxLength={4000} value={client.intro} placeholder="Расскажите, какой будет поездка"
          onChange={event => change({ ...client, intro: event.target.value })} />
      </label>
    </div>
    <section className={s.panel}>
      <h3>Описания событий</h3>
      {trip.days.map(day => {
        const events = trip.events.filter(event => event.date === day.date);
        if (!events.length) return null;
        return <details key={day.date} className={s.dayDetails}>
          <summary>{shortDate(day.date)} · {day.title}</summary>
          {events.map(event => <label key={event.id}>{event.title}
            <textarea aria-label={event.title} rows={3} value={event.description} onChange={input => describe(event.id, input.target.value)} />
          </label>)}
        </details>;
      })}
    </section>
  </section>;
}

export function BudgetView({ trip, edit }: { trip: Trip; edit: (event: TripEvent) => void }) {
  const [currency, setCurrency] = useState("RUB");
  const [rateInput, setRateInput] = useState("");
  const amount = total(trip);
  const pending = trip.events.filter(event => event.pending);
  const rate = Number(rateInput.trim().replace(",", "."));
  const hasRate = Number.isFinite(rate) && rate > 0;
  const display = (value: number) => {
    if (currency === "RUB") return money(value);
    if (!hasRate || !Number.isFinite(value / rate)) return "—";
    return new Intl.NumberFormat("ru-RU", { style: "currency", currency }).format(value / rate);
  };
  const groups = Object.entries(categories).map(([category, name]) => ({
    name,
    amount: trip.events.reduce((sum, event) => sum + (event.category === category ? cost(event, trip.participants) : 0), 0),
  })).sort((a, b) => b.amount - a.amount);
  return <section className={s.sectionStack}>
    <div className={s.sectionHead}><div><h2>Бюджет поездки</h2><p>Демонстрационная смета · цены событий в рублях</p></div></div>
    <div className={s.budgetFilters}>
      <label>Валюта отчёта <select value={currency} onChange={event => { setCurrency(event.target.value); setRateInput(""); }}>
        <option value="RUB">RUB</option><option value="USD">USD</option><option value="EUR">EUR</option>
      </select></label>
      {currency !== "RUB" && <label>Ручной курс · ₽ за 1 {currency}
        <input inputMode="decimal" value={rateInput} maxLength={14} onChange={event => setRateInput(event.target.value)} />
      </label>}
      {currency !== "RUB" && !hasRate && <p className={s.muted}>Введите положительный курс для пересчёта.</p>}
    </div>
    <div className={s.splitPanels}>
      <section className={s.panel}><h3>На всю группу</h3><strong className={s.budgetAmount}>{display(amount)}</strong>
        <p>{trip.participants} чел.{currency !== "RUB" && hasRate && ` · ${money(amount)}`}</p>
      </section>
      <section className={s.panel}><h3>На одного человека</h3><strong className={s.budgetAmount}>{display(amount / trip.participants)}</strong>
        <p>Средняя себестоимость{currency !== "RUB" && hasRate && ` · ${money(amount / trip.participants)}`}</p>
      </section>
    </div>
    <div className={s.splitPanels}>
      <section className={s.panel}><h3>Структура расходов</h3>
        {groups.map(group => {
          const share = amount ? group.amount / amount * 100 : 0;
          return <div key={group.name} className={s.budgetRow}>
            <div><span>{group.name}</span><strong>{display(group.amount)} · {Math.round(share)}%</strong></div>
            <progress value={share} max={100} aria-label={group.name} />
          </div>;
        })}
      </section>
      <section className={s.panel}><h3>Цены уточняются <small>{pending.length}</small></h3>
        <p className={s.muted}>{pending.length ? "Эти позиции пока не входят в итог." : "Нет позиций с неподтверждённой ценой."}</p>
        {pending.map(event => <button key={event.id} className={s.budgetItem} onClick={() => edit(event)}>
          <span><strong>{event.title}</strong><small>{shortDate(event.date)}{event.amount === null ? "" : ` · черновик: ${money(event.amount)} ${event.pricing === "person" ? "на человека" : "на группу"}`}</small></span><ArrowUpRight size={17} />
        </button>)}
      </section>
    </div>
  </section>;
}
