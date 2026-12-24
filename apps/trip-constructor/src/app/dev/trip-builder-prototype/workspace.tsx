"use client";

import { useState, useSyncExternalStore } from "react";
import { CalendarDays, Check, ClipboardCheck, Eye, FileJson, List, Map, MapPin, NotebookPen, RotateCcw, Users, Wallet } from "lucide-react";
import { CalendarView } from "./calendar-view";
import { demoTrip } from "./demo";
import { EventEditor, ImportDialog, ResetDialog } from "./dialogs";
import { blankEvent, findIssues, money, parseImport, schedule, serialize, shortDate, total, tripDates, weekday, type Issue, type Trip, type TripEvent } from "./model";
import { ClientView, DayView, MapView, ReviewView } from "./views";
import { Brand, BudgetView, ClientEdition, WorkView } from "./work-sections";
import s from "./prototype.module.css";

const modes = {
  calendar: ["Календарь", CalendarDays], day: ["День", List], review: ["Проверка", ClipboardCheck],
  map: ["Карта", Map], work: ["Заметки", NotebookPen], client: ["Клиентская редакция", Eye], budget: ["Бюджет", Wallet],
} as const;
type Mode = keyof typeof modes;
type State = { trip: Trip; history: Issue[]; deferred: string[] };
type EditorState = { value: TripEvent; isNew?: boolean; issue?: Issue };
const storeKey = "travel-club:trip-builder-prototype:v1";
const freshState = (trip: Trip): State => ({ trip, history: findIssues(trip), deferred: [] });
const initialState = freshState(demoTrip);
const storedSchema = (saved: string): State => {
  const record = JSON.parse(saved);
  const trip = parseImport(record.document);
  const history: Issue[] = Array.isArray(record.history) ? record.history.filter((issue: Issue | null) =>
    issue && typeof issue.id === "string" && typeof issue.eventId === "string" && typeof issue.title === "string" &&
    typeof issue.why === "string" && typeof issue.source === "string" && ["blocker", "warning", "tip"].includes(issue.level)) : findIssues(trip);
  const deferred: string[] = Array.isArray(record.deferred) ? record.deferred.filter((id: unknown) => typeof id === "string") : [];
  return { trip, history, deferred };
};
const ready = () => true;
const awaitingHydration = () => false;
const subscribe = () => () => {};

export function Workspace() {
  // The stable pre-hydration screen keeps the browser-only store out of server rendering.
  const hydrated = useSyncExternalStore(subscribe, ready, awaitingHydration);
  return hydrated ? <TripWorkspace /> : <main className={s.workspace}><p>Открываем маршрут…</p></main>;
}

function TripWorkspace() {
  const [state, setState] = useState(() => {
    try {
      const saved = localStorage.getItem(storeKey);
      return saved ? storedSchema(saved) : initialState;
    } catch { return initialState; }
  });
  const [mode, setMode] = useState<Mode>("calendar");
  const [date, setDate] = useState(state.trip.days[Math.min(1, state.trip.days.length - 1)].date);
  const [selected, setSelected] = useState("");
  const [issueId, setIssueId] = useState("");
  const [editor, setEditor] = useState<EditorState>();
  const [panel, setPanel] = useState<"import" | "reset">();
  const [preview, setPreview] = useState(false);
  const [notice, setNotice] = useState("");
  const [storageFailed, setStorageFailed] = useState(false);
  const { trip, deferred, history } = state;
  const active = findIssues(trip);
  const fixed = history.filter(issue => !active.some(item => item.id === issue.id));
  const estimate = total(trip);

  function store(next: State, message: string) {
    setState(next);
    setNotice(message);
    try {
      localStorage.setItem(storeKey, JSON.stringify({ document: serialize(next.trip), history: next.history, deferred: next.deferred }));
      setStorageFailed(false);
    } catch { setStorageFailed(true); }
  }
  function updateTrip(nextTrip: Trip, message: string) {
    const issues = findIssues(nextTrip);
    const newIssues = issues.filter(issue => !history.some(item => item.id === issue.id));
    const resolved = active.filter(issue => !issues.some(item => item.id === issue.id)).length;
    store({ trip: nextTrip, history: [...history, ...newIssues], deferred: deferred.filter(id => issues.some(issue => issue.id === id)) },
      resolved ? message + " Исправлено замечаний: " + resolved + "." : message);
  }
  function load(next?: Trip) {
    const newTrip = next ?? demoTrip;
    store(freshState(newTrip), next ? "Маршрут импортирован." : "Демонстрационный маршрут восстановлен.");
    setMode("calendar"); setDate(newTrip.days[0].date);
    setSelected(""); setIssueId(""); setPanel(undefined);
  }
  function chooseDay(day: string, id = "") {
    setDate(day);
    setSelected(id);
  }
  function openDay(day: string, id?: string) {
    chooseDay(day, id);
    setMode("day");
  }
  function openEditor(event: TripEvent, issue?: Issue) {
    if (!event.lastDate || date < event.date || date > event.lastDate) setDate(event.date);
    setSelected(event.id);
    setEditor({ value: event, issue });
    setNotice("");
  }
  function save(event: TripEvent, message = editor?.isNew ? "Событие добавлено." : "Изменения сохранены.") {
    const original = trip.events.find(item => item.id === event.id);
    const events = trip.events.slice();
    if (original && original.date === event.date) events[events.indexOf(original)] = event;
    else {
      if (original) events.splice(events.indexOf(original), 1);
      const before = events.findIndex(item => item.date === event.date && !item.lastDate && item.start > event.start);
      events.splice(before === -1 ? events.length : before, 0, event);
    }
    updateTrip({ ...trip, events }, message);
    if (!event.lastDate || date < event.date || date > event.lastDate) setDate(event.date);
    setSelected(event.id); setEditor(undefined);
  }
  function remove() {
    if (!editor) return;
    updateTrip({ ...trip, events: trip.events.filter(event => event.id !== editor.value.id) }, "Событие удалено.");
    setEditor(undefined); setSelected("");
  }
  function move(id: string, delta: number) {
    const events = trip.events.slice();
    const daily = schedule(trip, date);
    const current = daily.findIndex(event => event.id === id);
    const neighbor = daily[current + delta];
    if (current < 0 || !neighbor) return;
    const from = events.indexOf(daily[current]), to = events.indexOf(neighbor);
    [events[from], events[to]] = [events[to], events[from]];
    updateTrip({ ...trip, events }, "Порядок событий изменён. Время сохранилось.");
    setSelected(id);
  }
  function download() {
    const url = URL.createObjectURL(new Blob([serialize(trip)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url; link.download = "travel-club-trip-prototype.json"; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  if (preview) return <ClientView trip={trip} back={() => setPreview(false)} />;
  const props = { trip, date, selected, problems: active, edit: openEditor };
  return <main className={s.workspace}>
    <header className={s.top}>
      <div className={s.topInner}>
        <div className={s.brand}><Brand /><small>Прототип</small></div>
        <div className={s.topActions}>
          <span className={s.saveState} role="status">{storageFailed ? "Хранилище недоступно" : <><Check size={16} aria-hidden /> Локально</>}</span>
          <button className={s.button} onClick={() => setPanel("import")}><FileJson size={17} /> Импорт / экспорт</button>
          <button className={s.button} onClick={() => setPanel("reset")}><RotateCcw size={17} /> Сбросить демо</button>
        </div>
      </div>
    </header>
    <div className={mode === "calendar" ? `${s.content} ${s.wideContent}` : s.content}>
      <section className={s.hero} aria-label="Поездка">
        <div><p className={s.eyebrow}><MapPin size={15} /> {trip.destination}</p><h1>{trip.title}</h1>
          <p className={s.tripFacts}><CalendarDays size={16} /> {tripDates(trip)} <span>·</span><Users size={16} /> {trip.participants} чел.</p></div>
        {mode !== "client" && mode !== "calendar" && <button className={s.tripTotal} onClick={() => setMode("budget")}><span>Подтверждённая стоимость</span><strong>{money(estimate)}</strong>
          {trip.events.some(event => event.pending) && <small>Часть цен уточняется</small>}</button>}
      </section>
      <div className={s.navigation}>
        <nav className={s.modes} aria-label="Представления маршрута">
          {(Object.keys(modes) as Mode[]).map(id => {
            const [label, Icon] = modes[id];
            return <button key={id} aria-pressed={id === mode} onClick={() => { setMode(id); setNotice(""); }}>
              <Icon size={18} aria-hidden /><span>{label}</span>{id === "review" && active.length > 0 && <small>{active.length}</small>}
            </button>;
          })}
        </nav>
        {(mode === "day" || mode === "map") && <nav className={s.days} aria-label="Дни поездки">
          {trip.days.map(day => <button key={day.date} aria-pressed={date === day.date} onClick={() => chooseDay(day.date)}>
            <small>{weekday(day.date)}</small><strong>{shortDate(day.date)}</strong>
          </button>)}
        </nav>}
      </div>
      <div className={s.notice} aria-live="polite">{notice && <span><Check size={16} /> {notice}</span>}</div>
      {mode === "day" && <DayView {...props} move={move} create={() => setEditor({ value: blankEvent(date), isNew: true })} />}
      {mode === "calendar" && <CalendarView trip={trip} date={date} selected={selected} edit={openEditor} openDay={openDay}
        create={(day, start = "09:00", end = "10:00") => setEditor({ value: { ...blankEvent(day), start, end }, isNew: true })}
        reschedule={event => save(event, "Событие перенесено.")} notify={setNotice} />}
      {mode === "review" && <ReviewView trip={trip} active={active} fixed={fixed} deferred={deferred} selection={issueId}
        select={issue => { setIssueId(issue.id); const event = trip.events.find(item => item.id === issue.eventId); if (event) chooseDay(event.date, event.id); }}
        toggle={id => {
          const exists = deferred.includes(id);
          store({ ...state, deferred: exists ? deferred.filter(item => item !== id) : [...deferred, id] },
            exists ? "Замечание возвращено в проверку." : "Замечание отложено.");
        }} edit={openEditor} openDay={openDay} />}
      {mode === "map" && <MapView {...props} select={setSelected} />}
      {mode === "work" && <WorkView trip={trip} change={work => store({ ...state, trip: { ...trip, work } }, "")} />}
      {mode === "client" && <ClientEdition trip={trip} preview={() => setPreview(true)}
        change={client => store({ ...state, trip: { ...trip, client } }, "")}
        describe={(id, description) => updateTrip({ ...trip, events: trip.events.map(event => event.id === id ? { ...event, description } : event) }, "")} />}
      {mode === "budget" && <BudgetView trip={trip} edit={openEditor} />}
    </div>
    {editor && <EventEditor initial={editor.value} issue={editor.issue} isNew={Boolean(editor.isNew)} trip={trip}
      close={() => setEditor(undefined)} save={save} remove={remove} />}
    {panel === "import" && <ImportDialog close={() => setPanel(undefined)} load={load} download={download} />}
    {panel === "reset" && <ResetDialog close={() => setPanel(undefined)} reset={() => load()} />}
  </main>;
}
