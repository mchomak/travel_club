"use client";

import Image from "next/image";
import { useState, type FormEvent } from "react";
import { ArrowUpRight, Plus, Trash2 } from "lucide-react";
import { categories, cost, emptyWork, money, shortDate, total, type Trip, type TripEvent } from "./model";
import s from "./prototype.module.css";

type Work = NonNullable<Trip["work"]>;

export function Brand() {
  return <Image src="/prototype-travel-club.svg" width={84} height={40} alt="Travel Club" />;
}

export function WorkView({ trip, change }: { trip: Trip; change: (work: Work) => void }) {
  const work = trip.work ?? emptyWork;
  const notes = work.notes ?? (work.note ? [{ id: "original-note", text: work.note }] : []);
  const [task, setTask] = useState("");

  function changeNotes(next: typeof notes) {
    change({ ...work, notes: next, note: undefined });
  }

  function addTask(event: FormEvent) {
    event.preventDefault();
    if (!task.trim() || work.tasks.length >= 60) return;
    change({ ...work, tasks: [...work.tasks, { id: crypto.randomUUID(), text: task.trim(), done: false }] });
    setTask("");
  }

  return <section className={s.sectionStack}>
    <div className={s.sectionHead}><h2>Заметки, дела и контакты</h2></div>
    <div className={s.splitPanels}>
      <section className={s.panel} aria-labelledby="work-notes">
        <div className={s.panelHead}><h3 id="work-notes">Заметки</h3>
          <button className={s.button} disabled={notes.length >= 60}
            onClick={() => changeNotes([...notes, { id: crypto.randomUUID(), text: "" }])}><Plus size={16} /> Добавить заметку</button>
        </div>
        {notes.length === 0 && <p className={s.muted}>Добавьте первую заметку о поездке.</p>}
        {notes.map((note, index) => <div key={note.id} className={s.noteCard}>
          <textarea aria-label={`Заметка ${index + 1}`} rows={3} maxLength={8000} value={note.text}
            placeholder="Что важно помнить?"
            onChange={event => changeNotes(notes.map(row => row.id === note.id ? { ...row, text: event.target.value } : row))} />
          <button className={s.icon} aria-label={`Удалить заметку ${index + 1}`}
            onClick={() => changeNotes(notes.filter(row => row.id !== note.id))}><Trash2 size={16} /></button>
        </div>)}
      </section>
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
