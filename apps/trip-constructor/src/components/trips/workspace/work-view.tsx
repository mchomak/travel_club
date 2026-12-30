"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type ComponentProps, type FormEvent } from "react";
import { BookOpen, CheckSquare, ContactRound, NotebookPen, Plus, Trash2 } from "lucide-react";
import type { TripContact, TripInput, TripNote, TripTask } from "@/lib/contracts";
import styles from "./work-view.module.css";

type Removed = { kind: "notes"; value: TripNote; index: number } | { kind: "tasks"; value: TripTask; index: number } | { kind: "contacts"; value: TripContact; index: number };

function NoteField({ rows = 3, ...props }: ComponentProps<"textarea">) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const field = ref.current;
    if (!field) return;
    const resize = () => { field.style.height = "auto"; field.style.height = `${field.scrollHeight + 2}px`; };
    resize();
    if (typeof ResizeObserver === "undefined") { window.addEventListener("resize", resize); return () => window.removeEventListener("resize", resize); }
    let width = field.clientWidth;
    const observer = new ResizeObserver(() => { if (field.clientWidth !== width) { width = field.clientWidth; resize(); } });
    observer.observe(field);
    return () => observer.disconnect();
  }, [props.value]);
  return <textarea {...props} ref={ref} rows={rows} />;
}

function RequiredText({ value, onChange, onInvalid, label, maxLength, multiline = false }: {
  value: string; onChange: (value: string) => void; onInvalid: (invalid: boolean) => void; label: string; maxLength: number; multiline?: boolean;
}) {
  const [emptyDraft, setEmptyDraft] = useState<string | null>(null);
  const props = {
    "aria-label": label, "aria-invalid": emptyDraft !== null, maxLength, value: emptyDraft ?? value,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const next = event.target.value;
      if (!next.trim()) { setEmptyDraft(next); onInvalid(true); }
      else { setEmptyDraft(null); onInvalid(false); onChange(next); }
    },
  };
  return <>{multiline ? <NoteField {...props} /> : <input {...props} />}{emptyDraft !== null && <small role="alert">Поле обязательно. Введите текст или удалите запись; последнее сохранённое значение сохранено в черновике.</small>}</>;
}

export function WorkView({ trip, onChange, onTrip, onDay, onItem, onInvalidChange }: {
  trip: TripInput; onChange: (trip: TripInput) => void;
  onTrip: () => void; onDay: (id: string) => void; onItem: (id: string) => void;
  onInvalidChange?: (invalid: boolean) => void;
}) {
  const [task, setTask] = useState("");
  const [noteText, setNoteText] = useState("");
  const [contactName, setContactName] = useState("");
  const [focusedOwner, setFocusedOwner] = useState<string | null>(null);
  const [removed, setRemoved] = useState<Removed | null>(null);
  const [invalidFields, setInvalidFields] = useState<Set<string>>(() => new Set());
  const invalidCallback = useRef(onInvalidChange);
  useEffect(() => { invalidCallback.current = onInvalidChange; }, [onInvalidChange]);
  const hasNewDraft = task.length > 0 || noteText.length > 0 || contactName.length > 0;
  useEffect(() => { invalidCallback.current?.(invalidFields.size > 0 || hasNewDraft); }, [invalidFields, hasNewDraft]);
  useEffect(() => () => invalidCallback.current?.(false), []);
  function setInvalid(key: string, invalid: boolean) {
    setInvalidFields(previous => {
      if (previous.has(key) === invalid) return previous;
      const next = new Set(previous);
      if (invalid) next.add(key); else next.delete(key);
      return next;
    });
  }
  const notes = trip.notes ?? [], tasks = trip.tasks ?? [], contacts = trip.contacts ?? [];
  function remove(entry: Removed) {
    setRemoved(entry);
    setInvalid(`${entry.kind}:${entry.value.id}`, false);
    if (entry.kind === "notes") onChange({ ...trip, notes: notes.filter(row => row.id !== entry.value.id) });
    if (entry.kind === "tasks") onChange({ ...trip, tasks: tasks.filter(row => row.id !== entry.value.id) });
    if (entry.kind === "contacts") onChange({ ...trip, contacts: contacts.filter(row => row.id !== entry.value.id) });
  }
  function undo() {
    if (!removed) return;
    if (removed.kind === "notes" && !notes.some(row => row.id === removed.value.id)) {
      const next = [...notes]; next.splice(removed.index, 0, removed.value); onChange({ ...trip, notes: next });
    } else if (removed.kind === "tasks" && !tasks.some(row => row.id === removed.value.id)) {
      const next = [...tasks]; next.splice(removed.index, 0, removed.value); onChange({ ...trip, tasks: next });
    } else if (removed.kind === "contacts" && !contacts.some(row => row.id === removed.value.id)) {
      const next = [...contacts]; next.splice(removed.index, 0, removed.value); onChange({ ...trip, contacts: next });
    }
    setRemoved(null);
  }
  function addTask(event: FormEvent) {
    event.preventDefault();
    if (!task.trim() || tasks.length >= 60) return;
    onChange({ ...trip, tasks: [...tasks, { id: crypto.randomUUID(), text: task.trim(), done: false }] });
    setTask("");
  }
  return <section className={styles.view} aria-label="Заметки, дела и контакты">
    <h2><NotebookPen size={21} aria-hidden />Заметки, дела и контакты</h2>
    <p>Внутренние записи видны только организаторам. Описания этапов экскурсии могут публиковаться клиенту.</p>
    {hasNewDraft && <p role="status">Новая запись ещё не добавлена. Добавьте её или очистите поле перед переходом.</p>}
    {removed && <div role="status" className={styles.undo}>Запись удалена. <button type="button" onClick={undo}>Отменить</button></div>}
    <div className={styles.columns}>
      <section className={styles.panel} aria-labelledby="work-notes-heading">
        <h3 id="work-notes-heading"><BookOpen size={18} aria-hidden />Отдельные заметки</h3>
        <form className={styles.row} onSubmit={e => { e.preventDefault(); if (!noteText.trim() || notes.length >= 60) return; onChange({ ...trip, notes: [...notes, { id: crypto.randomUUID(), text: noteText.trim() }] }); setNoteText(""); }}><NoteField rows={1} className={styles.noteComposer} aria-label="Новая заметка" placeholder="Новая заметка" maxLength={8000} value={noteText} onChange={e => setNoteText(e.target.value)} /><button disabled={!noteText.trim() || notes.length >= 60}><Plus size={16} aria-hidden />Добавить заметку</button></form>
        {notes.map((note, index) => <div className={styles.card} key={note.id}>
          <label>Отдельная заметка<RequiredText multiline label={`Отдельная заметка ${index + 1}`} value={note.text} maxLength={8000} onInvalid={invalid => setInvalid(`notes:${note.id}`, invalid)} onChange={value => onChange({ ...trip, notes: notes.map(row => row.id === note.id ? { ...row, text: value } : row) })} /></label>
          <button type="button" aria-label="Удалить заметку" onClick={() => remove({ kind: "notes", value: note, index })}><Trash2 size={16} aria-hidden /></button></div>)}
      </section>
      <section className={styles.panel} aria-labelledby="work-tasks-heading">
        <h3 id="work-tasks-heading"><CheckSquare size={18} aria-hidden />Список дел <small>{tasks.filter(row => row.done).length} из {tasks.length}</small></h3>
        <form onSubmit={addTask} className={styles.row}><input aria-label="Новое дело" maxLength={300} value={task} onChange={e => setTask(e.target.value)} placeholder="Например, написать гиду" /><button disabled={!task.trim() || tasks.length >= 60}><Plus size={16} aria-hidden />Добавить</button></form>
        {tasks.map((item, index) => <div className={styles.row} key={item.id}>
          <input type="checkbox" aria-label={`Выполнено: ${item.text}`} checked={item.done} onChange={e => onChange({ ...trip, tasks: tasks.map(row => row.id === item.id ? { ...row, done: e.target.checked } : row) })} />
          <RequiredText label={`Дело ${index + 1}`} value={item.text} maxLength={300} onInvalid={invalid => setInvalid(`tasks:${item.id}`, invalid)} onChange={value => onChange({ ...trip, tasks: tasks.map(row => row.id === item.id ? { ...row, text: value } : row) })} />
          <button type="button" aria-label={`Удалить дело ${index + 1}`} onClick={() => remove({ kind: "tasks", value: item, index })}><Trash2 size={16} aria-hidden /></button></div>)}
      </section>
    </div>
    <section className={styles.panel} aria-labelledby="work-contacts-heading"><h3 id="work-contacts-heading"><ContactRound size={18} aria-hidden />Контакты этой поездки</h3>
      <form className={styles.row} onSubmit={e => { e.preventDefault(); if (!contactName.trim() || contacts.length >= 40) return; onChange({ ...trip, contacts: [...contacts, { id: crypto.randomUUID(), name: contactName.trim(), role: "", details: "" }] }); setContactName(""); }}><input aria-label="Имя нового контакта" placeholder="Имя нового контакта" maxLength={120} value={contactName} onChange={e => setContactName(e.target.value)} /><button disabled={!contactName.trim() || contacts.length >= 40}><Plus size={16} aria-hidden />Добавить контакт</button></form>
      {contacts.map((contact, index) => <div className={styles.contact} key={contact.id}>
        {([["name", "Имя"], ["role", "Роль"], ["details", "Телефон, почта или мессенджер"]] as const).map(([field, label]) => <label key={field}>{label}{field === "name"
          ? <RequiredText label={`${label} контакта ${index + 1}`} maxLength={120} value={contact.name} onInvalid={invalid => setInvalid(`contacts:${contact.id}`, invalid)} onChange={value => onChange({ ...trip, contacts: contacts.map(row => row.id === contact.id ? { ...row, name: value } : row) })} />
          : <input aria-label={`${label} контакта ${index + 1}`} maxLength={field === "details" ? 300 : 120} value={contact[field]} onChange={e => onChange({ ...trip, contacts: contacts.map(row => row.id === contact.id ? { ...row, [field]: e.target.value } : row) })} />}</label>)}
        <button type="button" aria-label={`Удалить контакт ${index + 1}`} onClick={() => remove({ kind: "contacts", value: contact, index })}><Trash2 size={16} aria-hidden /></button></div>)}
    </section>
    <section className={styles.panel} aria-labelledby="work-owner-notes-heading">
      <h3 id="work-owner-notes-heading">Внутренние заметки поездки, дней и событий</h3>
      <div className={styles.card}><div className={styles.owner}><button type="button" onClick={onTrip}><strong>Поездка</strong></button></div>
        <NoteField aria-label="Внутренняя заметка поездки" value={trip.internal_note} maxLength={8000} onChange={e => onChange({ ...trip, internal_note: e.target.value })} /></div>
      {trip.days.filter(day => day.internal_note || focusedOwner === `day:${day.id}`).map(day => <div className={styles.card} key={day.id}>
        <div className={styles.owner}><button type="button" onClick={() => onDay(day.id)}><strong>День · {day.title || day.date}</strong></button></div>
        <NoteField aria-label={`Внутренняя заметка дня ${day.title || day.date}`} value={day.internal_note} onFocus={() => setFocusedOwner(`day:${day.id}`)} onBlur={() => setFocusedOwner(null)} maxLength={8000} onChange={e => onChange({ ...trip, days: trip.days.map(row => row.id === day.id ? { ...row, internal_note: e.target.value } : row) })} /></div>)}
      {trip.items.filter(item => item.internal_note || focusedOwner === `item:${item.id}`).map(item => <div className={styles.card} key={item.id}>
        <div className={styles.owner}><button type="button" onClick={() => onItem(item.id)}><strong>Событие · {item.title}</strong></button></div>
        <NoteField aria-label={`Внутренняя заметка события ${item.title}`} value={item.internal_note} onFocus={() => setFocusedOwner(`item:${item.id}`)} onBlur={() => setFocusedOwner(null)} maxLength={8000} onChange={e => onChange({ ...trip, items: trip.items.map(row => row.id === item.id ? { ...row, internal_note: e.target.value } : row) })} /></div>)}
    </section>
  </section>;
}
