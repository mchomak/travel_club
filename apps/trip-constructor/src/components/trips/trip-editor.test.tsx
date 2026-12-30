import { nativeSelect, selectBrandOption } from "./brand-fields-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { TripEditor } from "./trip-editor";
import { TripProvider } from "./ui";
import { tripApi, type TripValidation } from "@/lib/trips";
import { reimportApi, type ReimportResult } from "@/lib/trip-reimport";
import { calculateTrip } from "@/lib/pricing";
import type { TripDocument, TripInput } from "@/lib/contracts";
import { vectors } from "../../test-fixtures";
import { emptyDay, newItem } from "@/lib/trip-ui";
import { buildCalendarEntries } from "@/lib/calendar";
import { mapsClient } from '@/lib/maps-client';
import * as draftSession from "@/lib/draft-session";

const navigation = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation }));
const mapsConfig=vi.hoisted(()=>({routing_enabled:false}));
vi.mock('@/lib/use-maps-config',()=>({useMapsConfig:()=>({config:{maps_key:null,search_enabled:false,routing_enabled:mapsConfig.routing_enabled},error:null,retry:vi.fn()})}));
beforeEach(() => { vi.stubGlobal("indexedDB", new IDBFactory()); vi.stubGlobal("IDBKeyRange", IDBKeyRange); });
afterEach(() => { draftSession.closeDrafts(false); cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); mapsConfig.routing_enabled=false; navigation.push.mockReset(); navigation.replace.mockReset(); history.replaceState(null, "", "/"); });
vi.mock("./trip-calendar", () => ({ TripCalendar: ({ days, items, calculation, baseCurrency, onCreateRange, onMoveItem, onMoveHotel, onEditDay, onOpenAirport, onOpenItem, onSelectDate, onJumpToDate }: {
  days: TripInput["days"]; items: TripInput["items"]; calculation: TripDocument["calculation"] | null; baseCurrency: string;
  onCreateRange: (dayId: string, start: string, end: string) => void;
  onMoveItem: (itemId: string, dayId: string, start: string, end: string, endDayId: string | null) => void;
  onMoveHotel: (itemId: string, checkIn: string, checkOut: string, dayId: string) => void;
  onEditDay: (dayId: string) => void;
  onOpenAirport: (itemId: string, kind: "before" | "after") => void;
  onOpenItem: (itemId: string) => void;
  onSelectDate: (dayId:string)=>void;
  onJumpToDate: (dayId:string)=>void;
}) => <div aria-label="Календарь поездки" data-currency={baseCurrency} data-total={calculation?.cost_total}>
  <button onClick={()=>onJumpToDate(days[1].id)}>Jump second day</button>
  <button onClick={()=>onSelectDate(days[1].id)}>Выбрать второй день</button>
  <button onClick={() => onCreateRange(days[0].id, "09:15", "10:45")}>Создать интервал</button>
  <button onClick={() => onMoveItem(items[0].id, days[1].id, "11:00", "12:00", null)}>Перенести событие</button>
  <button onClick={() => onMoveHotel(items[1].id, days[1].date, days[2].date, days[1].id)}>Перенести отель</button>
  <button onClick={() => onEditDay(days[1].id)}>Изменить день в календаре</button>
  <button onClick={() => onOpenAirport(items[0].id, "before")}>Настроить приезд в аэропорт</button>
  <button onClick={() => onOpenItem(items[0].id)}>Открыть первый пункт</button>
</div> }));

test("v2 shows the confirmed version alongside a dirty draft when calculations differ", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const calculation = { ...calculateTrip(input), cost_total: "999.00", client_price: "1200.00", profit: "201.00" };
  const document = { ...input, id: "v2-parity-dirty", version: 7, created_at: "", updated_at: "", created_by: "user", calculation } as TripDocument;
  const session = new draftSession.DraftSession(document, tripApi.save);
  session.change({ ...input, pricing_percent: "30" });
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  vi.spyOn(draftSession, "openDraft").mockResolvedValue(session);
  history.replaceState(null, "", `/admin/trips/${document.id}?workspace=v2&section=budget`);
  render(<TripProvider userId="test-user"><TripEditor id={document.id} /></TripProvider>);
  expect(await screen.findByText(/Предварительный расчёт отличается от сервера/)).toBeVisible();
  expect(screen.getByText(/Предварительный расчёт · подтверждена версия 7/)).toBeVisible();
  expect(screen.getByText("Подтверждённый расчёт версии 7")).toBeVisible();
  expect(screen.getByText("Цена продажи группы", { selector: "dt" }).nextSibling).toHaveTextContent("1 200,00 RUB");
  expect(nativeSelect(screen.getByLabelText("Наценка, %"))).toHaveValue("30");
});

test.each(["dirty", "offline"] as const)("keeps a pending price visible in %s state", async mode => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const day = emptyDay("2026-10-01");
  input.start_date = day.date; input.end_date = day.date; input.days = [day]; input.rates = [];
  const item = { ...newItem("transfer", day, input.base_currency, day.date), title: "Переезд без цены", price_pending: true };
  input.items = [item];
  const document = { ...input, id: `pending-${mode}`, version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  const session = new draftSession.DraftSession(document, tripApi.save);
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  vi.spyOn(draftSession, "openDraft").mockResolvedValue(session);
  vi.spyOn(tripApi, "validate").mockResolvedValue({ trip_id: document.id, version: 1, profile: "standard", issues: [{ id: "pending", code: "price_pending", category: "finance", severity: "warning", title: "Цена ожидает уточнения", message: "Уточните цену", path: "/trip/items/0/price_pending", item_id: item.id }] });
  history.replaceState(null, "", `/admin/trips/${document.id}?workspace=v2&section=review`);
  render(<TripProvider userId="test-user"><TripEditor id={document.id} /></TripProvider>);
  const issueList = await screen.findByRole("navigation", { name: "Список замечаний" });
  expect(within(issueList).getByRole("button", { name: /Цена ожидает уточнения/ })).toBeVisible();
  if (mode === "dirty") act(() => session.change({ ...input, internal_title: "Изменённая поездка" }));
  else {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    act(() => window.dispatchEvent(new Event("offline")));
  }
  expect(within(issueList).getByRole("button", { name: /\u0426\u0435\u043d\u0430 \u043e\u0436\u0438\u0434\u0430\u0435\u0442 \u0443\u0442\u043e\u0447\u043d\u0435\u043d\u0438\u044f/ })).toBeVisible();
  expect(screen.queryByText(/\u0412 \u0442\u0435\u043a\u0443\u0449\u0435\u043c \u0447\u0435\u0440\u043d\u043e\u0432\u0438\u043a\u0435 \u0441\u0442\u043e\u0438\u043c\u043e\u0441\u0442\u044c/)).not.toBeInTheDocument();
  if (mode === "offline") expect(screen.getByText(/\u041d\u0435\u0442 \u0441\u0435\u0442\u0438/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /\u0421\u043c\u0435\u0442\u0430 \u043d\u0435\u043f\u043e\u043b\u043d\u0430\u044f/ }));
  const pending = screen.getByRole("region", { name: /\u0426\u0435\u043d\u044b \u0443\u0442\u043e\u0447\u043d\u044f\u044e\u0442\u0441\u044f/ });
  fireEvent.click(within(pending).getByRole("button", { name: /\u041f\u0435\u0440\u0435\u0435\u0437\u0434 \u0431\u0435\u0437 \u0446\u0435\u043d\u044b/ }));
  expect(screen.getByRole("group", { name: /\u0421\u0432\u043e\u0434\u043a\u0430 \u0441\u043e\u0431\u044b\u0442\u0438\u044f/ })).toBeVisible();
});

test("v2 uses the requested section, preserves its day and changes sections without saving", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const days = [emptyDay("2026-10-01"), emptyDay("2026-10-02")];
  input.start_date = days[0].date; input.end_date = days[1].date; input.days = days; input.items = []; input.rates = [];
  const document = { ...input, id: "v2-navigation", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const save = vi.spyOn(tripApi, "save");
  history.replaceState(null, "", `/admin/trips/${document.id}?workspace=v2&section=day&day=${days[1].id}`);
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  const nav = await screen.findByRole("navigation", { name: "Разделы поездки" });
  expect(within(nav).getByRole("button", { name: "День" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("navigation", { name: "Дни поездки" }).querySelector('[aria-pressed="true"]')).toHaveTextContent("2");
  await user.click(within(nav).getByRole("button", { name: "Заметки" }));
  expect(new URLSearchParams(location.search).get("day")).toBe(days[1].id);
  expect(new URLSearchParams(location.search).get("section")).toBe("notes");
  expect(save).not.toHaveBeenCalled();
});

test("v2 map day selection stays in sync with the day view", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const days = [emptyDay("2026-10-01"), emptyDay("2026-10-02")];
  input.start_date = days[0].date; input.end_date = days[1].date; input.days = days; input.items = []; input.rates = [];
  const document = { ...input, id: "v2-map-navigation", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  history.replaceState(null, "", `/admin/trips/${document.id}?workspace=v2&section=map&day=${days[0].id}`);
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  const map = await screen.findByRole("region", { name: "Карта дня" });
  await user.click(within(within(map).getByRole("navigation", { name: "Дни поездки" })).getAllByRole("button")[1]);
  expect(new URLSearchParams(location.search).get("day")).toBe(days[1].id);
  await user.click(within(screen.getByRole("navigation", { name: "Разделы поездки" })).getByRole("button", { name: "День" }));
  expect(screen.getByRole("navigation", { name: "Дни поездки" }).querySelector('[aria-pressed="true"]')).toHaveTextContent("2");
});

test("v2 client edition contains the trip overview map controls", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const day = emptyDay("2026-10-01");
  input.days = [day]; input.start_date = day.date; input.end_date = day.date; input.items = [];
  const document = { ...input, id: "overview-map", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  history.replaceState(null, "", `/admin/trips/${document.id}?section=map`);
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  await screen.findByRole("region", { name: "Карта дня" });
  expect(screen.getByText("Карты путешествия")).not.toBeVisible();
  fireEvent.click(within(screen.getByRole("navigation", { name: "Разделы поездки" })).getByRole("button", { name: "Клиентская редакция" }));
  fireEvent.click(screen.getByText("Обзорная карта путешествия"));
  expect(screen.getByText("Карты путешествия")).toBeVisible();
});

test("v2 work records update the draft and navigate to their owner", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const days = [emptyDay("2026-10-01"), { ...emptyDay("2026-10-02"), internal_note: "Заметка дня" }];
  input.start_date = days[0].date; input.end_date = days[1].date; input.days = days; input.items = []; input.rates = [];
  const document = { ...input, id: "v2-work-navigation", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  const session = new draftSession.DraftSession(document, tripApi.save);
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  vi.spyOn(draftSession, "openDraft").mockResolvedValue(session);
  history.replaceState(null, "", `/admin/trips/${document.id}?workspace=v2&section=notes&day=${days[0].id}`);
  const user = userEvent.setup();
  render(<TripProvider userId="test-user"><TripEditor id={document.id} /></TripProvider>);
  await user.type(await screen.findByLabelText("Новое дело"), "Позвонить гиду");
  await user.click(screen.getByRole("button", { name: /^Добавить$/ }));
  await user.click(screen.getByRole("checkbox", { name: "Выполнено: Позвонить гиду" }));
  expect(session.draft.tasks).toEqual([expect.objectContaining({ text: "Позвонить гиду", done: true })]);
  const dayNote = screen.getByLabelText(`Внутренняя заметка дня ${days[1].title || days[1].date}`);
  await user.click(within(dayNote.parentElement!).getByRole("button"));
  expect(new URLSearchParams(location.search).get("section")).toBe("day");
  expect(new URLSearchParams(location.search).get("day")).toBe(days[1].id);
});

test("v2 keeps an empty required work field until it is corrected or deleted", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  input.notes = [{ id: crypto.randomUUID(), text: "Сохранённая заметка" }];
  const document = { ...input, id: "v2-work-invalid", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  history.replaceState(null, "", `/admin/trips/${document.id}?workspace=v2&section=notes`);
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  const field = await screen.findByLabelText("Отдельная заметка 1");
  await user.clear(field);
  const nav = screen.getByRole("navigation", { name: "Разделы поездки" });
  await user.click(within(nav).getByRole("button", { name: "День" }));
  expect(within(nav).getByRole("button", { name: "Заметки" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText("Заполните обязательные поля или удалите запись перед переходом.")).toBeVisible();
  const unload = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);
  await user.type(field, "Исправлено");
  await user.click(within(nav).getByRole("button", { name: "День" }));
  expect(within(nav).getByRole("button", { name: "День" })).toHaveAttribute("aria-pressed", "true");
});

test("v2 restores the selected local draft day when the server does not have it yet", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const first = emptyDay("2026-10-01"), local = emptyDay("2026-10-02");
  input.start_date = first.date; input.end_date = first.date; input.days = [first]; input.items = []; input.rates = [];
  const document = { ...input, id: "v2-local-day", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  const session = new draftSession.DraftSession(document, tripApi.save);
  session.change({ ...input, end_date: local.date, days: [first, local] });
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  vi.spyOn(draftSession, "openDraft").mockResolvedValue(session);
  const key = `travel-club:workspace:test-user:${document.id}`;
  localStorage.setItem(key, JSON.stringify({ section: "day", day: local.id }));
  history.replaceState(null, "", `/admin/trips/${document.id}?workspace=v2`);
  try {
    render(<TripProvider userId="test-user"><TripEditor id={document.id} /></TripProvider>);
    const nav = await screen.findByRole("navigation", { name: "Дни поездки" });
    expect(within(nav).getByRole("button", { name: /^2 окт/ })).toHaveAttribute("aria-pressed", "true");
  } finally { localStorage.removeItem(key); }
});

test("v2 uses last available preferences when URL section and day are stale", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  input.days = [emptyDay("2026-10-01"), emptyDay("2026-10-02")];
  input.start_date = input.days[0].date; input.end_date = input.days[1].date; input.items = []; input.rates = [];
  const document = { ...input, id: "v2-stale-url", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const key = `travel-club:workspace:undefined:${document.id}`;
  localStorage.setItem(key, JSON.stringify({ section: "day", day: input.days[1].id }));
  history.replaceState(null, "", `/admin/trips/${document.id}?workspace=v2&section=obsolete&day=obsolete`);
  try {
    render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
    const nav = await screen.findByRole("navigation", { name: "Дни поездки" });
    expect(within(nav).getByRole("button", { name: /^2 окт/ })).toHaveAttribute("aria-pressed", "true");
  } finally { localStorage.removeItem(key); }
});

test("v2 settings shows destinations and safely opens the corresponding day", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  input.days = [{ ...emptyDay("2026-10-01"), country: "Италия", city: "Рим" }, emptyDay("2026-10-02")];
  input.start_date = input.days[0].date; input.end_date = input.days[1].date; input.items = []; input.rates = [];
  const document = { ...input, id: "v2-settings-places", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  history.replaceState(null, "", `/admin/trips/${document.id}?workspace=v2`);
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Команды поездки" }));
  await user.click(screen.getByRole("button", { name: "Настройки" }));
  const settings = screen.getByRole("dialog", { name: "Параметры поездки" });
  await user.click(within(settings).getByRole("button", { name: /Италия.*Рим/ }));
  expect(await screen.findByRole("dialog", { name: "Детали дня" })).toBeVisible();
  expect(nativeSelect(screen.getByLabelText("Город"))).toHaveValue("Рим");
  expect(new URLSearchParams(location.search).get("day")).toBe(input.days[0].id);
});

test("legacy settings link closes without reopening on reload", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const document = { ...input, id: "legacy-settings", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  history.replaceState(null, "", `/admin/trips/${document.id}?section=calendar&panel=settings`);
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  const settings = await screen.findByRole("dialog", { name: "Параметры поездки" });
  await user.click(within(settings).getByRole("button", { name: "Отмена" }));
  expect(new URLSearchParams(location.search).has("panel")).toBe(false);
  expect(screen.queryByRole("dialog", { name: "Параметры поездки" })).not.toBeInTheDocument();
});

test("back keeps the map URL while stop selection is unsaved", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const day = emptyDay("2026-10-01");
  input.days = [day]; input.start_date = day.date; input.end_date = day.date; input.items = []; input.rates = [];
  const document = { ...input, id: "dirty-map-history", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ status: "missing", message: null, candidates: [{ source_key: "city", source_hash: "hash", label: "Paris" }], stops: [], generated_at: null, size_bytes: null })));
  const current = `/admin/trips/${document.id}?section=client`;
  history.replaceState(null, "", current);
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByText("Обзорная карта путешествия"));
  await user.click(screen.getByText("\u041a\u0430\u0440\u0442\u044b \u043f\u0443\u0442\u0435\u0448\u0435\u0441\u0442\u0432\u0438\u044f"));
  await user.click(await screen.findByRole("button", { name: "\u0414\u043e\u0431\u0430\u0432\u0438\u0442\u044c Paris" }));
  act(() => {
    history.replaceState(null, "", `/admin/trips/${document.id}?section=calendar`);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  expect(location.pathname + location.search).toBe(current);
  expect(screen.getByText("Обзорная карта путешествия")).toBeVisible();
  expect(screen.getByRole("button", { name: "\u0421\u043e\u0445\u0440\u0430\u043d\u0438\u0442\u044c \u043e\u0441\u0442\u0430\u043d\u043e\u0432\u043a\u0438" })).toBeEnabled();
});

test("v2 preserves the unfinished day form when browser history changes", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  input.days = [emptyDay("2026-10-01"), emptyDay("2026-10-02")];
  input.start_date = input.days[0].date; input.end_date = input.days[1].date; input.items = []; input.rates = [];
  const document = { ...input, id: "v2-history-form", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const current = `/admin/trips/${document.id}?workspace=v2&section=day&day=${input.days[1].id}`;
  history.replaceState(null, "", current);
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Детали дня" }));
  const title = screen.getByLabelText("Название дня");
  await user.type(title, "Новый план");
  act(() => {
    history.replaceState(null, "", `/admin/trips/${document.id}?workspace=v2&section=calendar&day=${input.days[0].id}`);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  expect(await screen.findByText("Незавершённая форма сохранена на устройстве. Её можно восстановить ниже.")).toBeInTheDocument();
  expect(location.search).toContain(`day=${input.days[0].id}`);
  await user.click(screen.getByRole("button", { name: "Восстановить форму" }));
  expect(nativeSelect(screen.getByLabelText("Название дня"))).toHaveValue("Новый план");
});

test("v2 keeps an unfinished form open if it cannot be saved during history navigation", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  input.days = [emptyDay("2026-10-01")];
  input.start_date = input.days[0].date; input.end_date = input.days[0].date; input.items = []; input.rates = [];
  const document = { ...input, id: "v2-history-storage-error", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  const session = new draftSession.DraftSession(document, tripApi.save);
  vi.spyOn(session, "retryLocal").mockRejectedValue(new Error("storage unavailable"));
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  vi.spyOn(draftSession, "openDraft").mockResolvedValue(session);
  history.replaceState(null, "", `/admin/trips/${document.id}?workspace=v2&section=day`);
  const user = userEvent.setup();
  render(<TripProvider userId="test-user"><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Детали дня" }));
  await user.type(screen.getByLabelText("Название дня"), "Новый план");
  act(() => {
    history.replaceState(null, "", `/admin/trips/${document.id}?workspace=v2&section=calendar`);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  expect(await within(screen.getByRole("dialog", { name: "Детали дня" })).findByRole("alert")).toHaveTextContent("Не удалось сохранить форму на устройстве");
  expect(nativeSelect(screen.getByLabelText("Название дня"))).toHaveValue("Новый план");
  await user.click(within(screen.getByRole("dialog", { name: "Детали дня" })).getByRole("button", { name: "Отмена" }));
  expect(screen.getByRole("navigation", { name: "Разделы поездки" }).querySelector('[aria-pressed="true"]')).toHaveTextContent("Календарь");
  expect(location.search).toContain("section=calendar");
});

test("v2 review shows and opens existing unscheduled events", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const day = emptyDay("2026-10-01");
  input.start_date = day.date; input.end_date = day.date; input.days = [day]; input.rates = [];
  input.items = [{ ...newItem("activity", day, input.base_currency, day.date), title: "Прогулка без времени", start_time: null, end_time: null }];
  const document = { ...input, id: "v2-unscheduled", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  history.replaceState(null, "", `/admin/trips/${document.id}?workspace=v2&section=review`);
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: /Прогулка без времени/ }));
  expect(screen.getByRole("group", { name: "Сводка события" })).toHaveTextContent("Прогулка без времени");
});

test("opens the compact editor for a saved event", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const day = emptyDay("2026-10-01");
  input.start_date = day.date; input.end_date = day.date; input.days = [day]; input.rates = [];
  input.items = [{ ...newItem("flight", day, input.base_currency, day.date), title: "Рейс" }];
  const document = { ...input, id: "compact-integration", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  history.replaceState(null, "", `/admin/trips/${document.id}?section=calendar`);
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Открыть первый пункт" }));
  expect(screen.getByRole("group", { name: "Сводка события" })).toHaveTextContent("Рейс");
  expect(screen.getByLabelText("Название события")).toBeVisible();
});

test("keeps a changed event exchange rate when saving the trip", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const day = emptyDay("2026-10-01");
  input.start_date = day.date; input.end_date = day.date; input.days = [day]; input.rates = [];
  input.base_currency = "RUB";
  input.items = [{ ...newItem("flight", day, "RUB", day.date), title: "Рейс", unit_price: "100" }];
  const document = { ...input, id: "compact-rate", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  history.replaceState(null, "", `/admin/trips/${document.id}?section=calendar`);
  const save = vi.spyOn(tripApi, "save").mockResolvedValue(document);
  const user = userEvent.setup();
  render(<TripProvider userId="test-user"><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Открыть первый пункт" }));
  await user.click(screen.getByText("Стоимость", { selector: "strong" }));
  await selectBrandOption(user, screen.getByLabelText("Валюта цены"), "USD");
  await user.type(screen.getByLabelText("Курс USD"), "90");
  const form = screen.getByRole("group", { name: "Сводка события" }).closest("form")!;
  await user.click(within(form).getByRole("button", { name: "Сохранить" }));
  await waitFor(() => expect(form).not.toBeInTheDocument());
  await waitFor(() => expect(save).toHaveBeenCalled(), { timeout: 5000 });
  expect(save.mock.calls.at(-1)![1].rates).toContainEqual({ currency: "USD", rate: "90" });
  expect(save.mock.calls.at(-1)![1].items[0]).toMatchObject({ currency: "USD", unit_price: "100" });
});

test("retains a dirty event when delete and discard are cancelled", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const day = emptyDay("2026-10-01");
  input.start_date = day.date; input.end_date = day.date; input.days = [day]; input.rates = [];
  input.items = [{ ...newItem("flight", day, input.base_currency, day.date), title: "Рейс" }];
  const document = { ...input, id: "compact-discard", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  history.replaceState(null, "", `/admin/trips/${document.id}?section=calendar`);
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Открыть первый пункт" }));
  await user.click(screen.getByText("Маршрут", { selector: "strong" }));
  const title = screen.getByLabelText("Название события");
  await user.clear(title); await user.type(title, "Черновик");
  await user.click(screen.getByRole("button", { name: "Удалить элемент" }));
  const confirm = screen.getByRole("dialog", { name: "Удалить элемент?" });
  expect(within(confirm).getByText(/несохранённые изменения/i)).toBeVisible();
  await user.click(within(confirm).getByRole("button", { name: "Отмена" }));
  const form = title.closest("form")!;
  await user.click(within(form).getByRole("button", { name: "Отмена" }));
  await user.click(within(screen.getByRole("dialog", { name: "Закрыть без сохранения?" })).getByRole("button", { name: "Отмена" }));
  expect(nativeSelect(title)).toHaveValue("Черновик");
});

test("day photo upload uses the open trip in v2", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  input.days = [emptyDay("2026-10-01"), emptyDay("2026-10-02")];
  input.start_date = input.days[0].date; input.end_date = input.days[1].date; input.items = [];
  const doc = { ...input, id: "photo-trip", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(doc);
  const upload = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ id: "upload-0123456789abcdef0123456789abcdef" }), { status: 201 }));
  vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 800, height: 600, close: vi.fn() }));
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = vi.fn(() => "blob:preview");
    static revokeObjectURL = vi.fn();
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect: vi.fn(), drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(callback => callback(new Blob(["processed"], { type: "image/jpeg" })));

  history.replaceState(null, "", `/admin/trips/${doc.id}?section=day&day=${input.days[0].id}`);
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id="photo-trip" /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Детали дня" }));
  await user.upload(screen.getByLabelText(/JPEG/), new File(["image"], "photo.jpg", { type: "image/jpeg" }));
  await waitFor(() => expect(upload).toHaveBeenCalledWith("/api/trips/photo-trip/photos", expect.objectContaining({ method: "POST", body: expect.any(Blob) })));
  await waitFor(() => expect(screen.getByRole("img")).toHaveAttribute("src", "/api/trips/photo-trip/photos/upload-0123456789abcdef0123456789abcdef"));
});

test('day map changes date with its selection',async()=>{
 const input=structuredClone(vectors.cases[0].input) as TripInput;
 input.days=[emptyDay('2026-10-01'),emptyDay('2026-10-02')];input.start_date=input.days[0].date;input.end_date=input.days[1].date;input.items=[];
 const document={...input,id:'map-trip',version:1,created_at:'',updated_at:'',created_by:'user',calculation:calculateTrip(input)} as TripDocument;
 vi.spyOn(tripApi,'get').mockResolvedValue(document);
 history.replaceState(null, "", "/admin/trips/map-trip?section=map");
 render(<TripProvider><TripEditor id="map-trip"/></TripProvider>);
 const map=await screen.findByRole('region',{name:'\u041a\u0430\u0440\u0442\u0430 \u0434\u043d\u044f'});
 const buttons=within(within(map).getByRole('navigation', { name: 'Дни поездки' })).getAllByRole('button');
 expect(buttons[0]).toHaveAttribute('aria-pressed', 'true');
 await userEvent.click(buttons[1]);
 expect(within(screen.getByRole('navigation', { name: 'Дни поездки' })).getAllByRole('button')[1]).toHaveAttribute('aria-pressed', 'true');
 expect(new URLSearchParams(location.search).get('day')).toBe(input.days[1].id);
});

test("opening a calendar day retains local budget edits", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  input.days = [emptyDay("2026-10-01"), emptyDay("2026-10-02")];
  input.start_date = input.days[0].date; input.end_date = input.days[1].date; input.items = [];
  const document = { ...input, id: "day-save-trip", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const save = vi.spyOn(tripApi, "save").mockImplementation(async (_id, update) => ({ ...document, ...update, version: update.version + 1, calculation: calculateTrip(update) }) as TripDocument);
  history.replaceState(null, "", `/admin/trips/${document.id}?section=budget`);
  const user = userEvent.setup();
  render(<TripProvider userId="test-user"><TripEditor id="day-save-trip" /></TripProvider>);
  fireEvent.change(await screen.findByLabelText("\u041d\u0430\u0446\u0435\u043d\u043a\u0430, %"), { target: { value: "15" } });
  await user.click(screen.getByRole("button", { name: "\u041a\u0430\u043b\u0435\u043d\u0434\u0430\u0440\u044c" }));
  await user.click(screen.getByRole("button", { name: "\u0418\u0437\u043c\u0435\u043d\u0438\u0442\u044c \u0434\u0435\u043d\u044c \u0432 \u043a\u0430\u043b\u0435\u043d\u0434\u0430\u0440\u0435" }));
  expect(new URLSearchParams(location.search).get("day")).toBe(input.days[1].id);
  await user.click(screen.getByRole("button", { name: "\u0411\u044e\u0434\u0436\u0435\u0442" }));
  expect(nativeSelect(screen.getByLabelText("\u041d\u0430\u0446\u0435\u043d\u043a\u0430, %"))).toHaveValue("15");
  await waitFor(() => expect(save).toHaveBeenCalled(), { timeout: 5000 });
  expect(save.mock.calls[0][1]).toMatchObject({ pricing_percent: "15" });
});

test("an edit that failed to save survives section changes, undo, redo and retry", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const document = { ...input, id: "day-retry-trip", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const save = vi.spyOn(tripApi, "save").mockRejectedValueOnce(new Error("Сохранение дня не удалось"))
    .mockImplementation(async (_id, update) => ({ ...document, ...update, version: update.version + 1, calculation: calculateTrip(update) }) as TripDocument);
  history.replaceState(null, "", `/admin/trips/${document.id}?section=budget`);
  const receipt = vi.fn(async () => Response.json({}, { status: 404 }));
  vi.stubGlobal("fetch", receipt);
  const user = userEvent.setup();
  render(<TripProvider userId="test-user"><TripEditor id="day-retry-trip" /></TripProvider>);
  fireEvent.change(await screen.findByLabelText("Наценка, %"), { target: { value: "19" } });
  expect(await screen.findByText("Сохранение дня не удалось", {}, { timeout: 5000 })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "\u041a\u0430\u043b\u0435\u043d\u0434\u0430\u0440\u044c" }));
  await user.click(screen.getByRole("button", { name: "\u0411\u044e\u0434\u0436\u0435\u0442" }));
  await user.click(screen.getByRole("button", { name: "Отменить изменение" }));
  expect(nativeSelect(screen.getByLabelText("Наценка, %"))).toHaveValue(input.pricing_percent);
  await user.click(screen.getByRole("button", { name: "Повторить изменение" }));
  expect(nativeSelect(screen.getByLabelText("Наценка, %"))).toHaveValue("19");
  await user.click(screen.getByRole("button", { name: "\u041f\u043e\u0432\u0442\u043e\u0440\u0438\u0442\u044c" }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2), { timeout: 5000 });
  expect(save.mock.calls[1][1]).toMatchObject({ pricing_percent: "19", version: 1 });
  expect(save.mock.calls[1][3]).toBe(save.mock.calls[0][3]);
  expect(receipt.mock.calls.length).toBeGreaterThan(0);
}, 15000);


test('map creation persists a calendar taxi and its pending price opens the standard editor',async()=>{
 mapsConfig.routing_enabled=true;
 const day=emptyDay('2026-10-01');
 const input=structuredClone(vectors.cases[0].input) as TripInput;
 input.start_date=day.date;input.end_date=day.date;input.days=[day];input.rates=[];
 const point={name:'Парк',address:'',latitude:1,longitude:2,provider:'manual' as const};
 input.items=[{...newItem('activity',day,input.base_currency,day.date),title:'Парк',start_time:'12:00',end_time:'13:00',map_place:point},{...newItem('meal',day,input.base_currency,day.date),title:'Кафе',start_time:'15:00',end_time:'16:00',map_place:{...point,name:'Кафе',latitude:3}}];
 const document={...input,id:'map-save-trip',version:1,created_at:'',updated_at:'',created_by:'user',calculation:calculateTrip(input)} as TripDocument;
 vi.spyOn(tripApi,'get').mockResolvedValue(document);
 const save=vi.spyOn(tripApi,'save').mockImplementation(async(_id,update)=>({...document,...update,version:update.version+1,calculation:calculateTrip(update)}) as TripDocument);
 vi.spyOn(mapsClient,'route').mockResolvedValue({status:'ok',distance_m:900,duration_s:540,geometry:null,approximate:false,message:null});
 history.replaceState(null, "", `/admin/trips/${document.id}?section=map`);
 const user=userEvent.setup();render(<TripProvider userId="test-user"><TripEditor id="map-save-trip"/></TripProvider>);
 await user.click(await screen.findByRole('button',{name:/Переезд.*Парк.*Кафе/}));
 const button=await screen.findByRole('button',{name:'Добавить в маршрут'});
 await waitFor(()=>expect(button).toBeEnabled());await user.click(button);
 await waitFor(()=>expect(save).toHaveBeenCalled(), {timeout: 5000});
 expect(save.mock.calls.at(-1)![1].items.find(item=>item.auto_transfer)).toMatchObject({subtype:'taxi',start_time:'14:51',end_time:'15:00',price_pending:true,included:false});
 await user.click(screen.getByRole('button',{name:'\u0411\u044e\u0434\u0436\u0435\u0442'}));
 await user.click(within(screen.getByRole('region',{name:'\u0426\u0435\u043d\u044b \u0443\u0442\u043e\u0447\u043d\u044f\u044e\u0442\u0441\u044f'})).getByRole('button',{name:/\u0422\u0430\u043a\u0441\u0438 1/}));
 const editor=screen.getByRole('dialog');
 expect(within(editor).getByRole('button',{name:'Сохранить'})).toBeVisible();
 await user.click(within(editor).getByText('Стоимость', { selector: 'strong' }));
 const price=within(editor).getByLabelText('Цена за единицу');
 await user.clear(price);await user.type(price,'500');
 await selectBrandOption(user, within(editor).getByLabelText('Статус стоимости'), 'known');
 await user.click(within(editor).getByLabelText('Учитывать в стоимости поездки'));
 await user.click(within(editor).getByRole('button',{name:'Сохранить'}));
 await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
 await waitFor(()=>expect(save.mock.calls.at(-1)![1].items.find(item=>item.auto_transfer)).toMatchObject({unit_price:'500',price_pending:false,included:true}), {timeout: 5000});

 expect(screen.queryByText(/\u0421\u043c\u0435\u0442\u0430 \u043d\u0435\u043f\u043e\u043b\u043d\u0430\u044f/)).not.toBeInTheDocument();
}, 15000);

test("extra expense buttons create an unscheduled per-person item and keep legacy insurance visible", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  input.items = [{ ...newItem("insurance", null, input.base_currency, input.start_date), title: "Старая страховка", unit_price: "80" }];
  const calculation = calculateTrip(input);
  const document = { ...input, id: "expenses-trip", version: 1, created_at: "", updated_at: "", created_by: "user", calculation } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const save = vi.spyOn(tripApi, "save").mockImplementation(async (_id, update) => {
    const updatedCalculation = calculateTrip(update);
    return { ...document, ...update, version: update.version + 1, calculation: updatedCalculation,
      items: update.items.map(item => ({ ...item, ...updatedCalculation.items.find(result => result.id === item.id)! })) };
  });
  history.replaceState(null, "", `/admin/trips/${document.id}?section=day`);
  const user = userEvent.setup();
  render(<TripProvider userId="test-user"><TripEditor id="expenses-trip" /></TripProvider>);
  const events = await screen.findByRole("region", { name: "Добавить в маршрут" });
  expect(within(events).getAllByRole("button")).toHaveLength(5);
  expect(within(events).queryByRole("button", { name: /страховка/i })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "\u0411\u044e\u0434\u0436\u0435\u0442" }));
  const expenses = screen.getByRole("region", { name: "Дополнительные расходы" });
  expect(within(expenses).getByRole("button", { name: /Старая страховка/ })).toBeInTheDocument();
  await user.click(within(expenses).getByRole("button", { name: "SIM-карта" }));
  const panel = screen.getByRole("dialog");
  await user.click(within(panel).getByRole("tab", { name: "Стоимость" }));
  expect(nativeSelect(within(panel).getByRole("combobox", { name: "Правило расчёта" }))).toHaveValue("per_person");
  expect(within(panel).queryByRole("group", { name: "Время" })).not.toBeInTheDocument();
  await user.click(within(panel).getByRole("button", { name: "Изменить категорию" }));
  expect(nativeSelect(within(panel).getByRole("combobox", { name: "Подкатегория" }))).toHaveValue("sim");
  await user.click(within(panel).getByRole("button", { name: "Применить категорию" }));
  await user.click(within(panel).getByRole("tab", { name: "Стоимость" }));
  await user.clear(within(panel).getByLabelText("Цена за единицу"));
  await user.type(within(panel).getByLabelText("Цена за единицу"), "10");
  await user.click(within(panel).getByRole("button", { name: "Сохранить" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await waitFor(() => expect(save).toHaveBeenCalled(), { timeout: 5000 });
  const saved = save.mock.calls.at(-1)![1];
  expect(saved.items.find(item => item.subtype === "sim")).toMatchObject({ type: "other", day_id: null, start_time: null, end_time: null, calculation_mode: "per_person", unit_price: "10" });
  expect(saved.items.find(item => item.type === "insurance")).toMatchObject({ title: "Старая страховка", unit_price: "80" });
  expect(calculateTrip(saved).general_total).toBe("270.00");
});

test.each([
  ["activity", "Новый элемент", "Начало", "Окончание"],
  ["flight", "Новый перелёт", "Вылет", "Прилёт"],
])("calendar creation updates the dialog title after choosing %s and leaves the draft untouched", async (type, heading, start, end) => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  input.end_date = "2026-10-03";
  input.days = [emptyDay("2026-10-01"), emptyDay("2026-10-02"), emptyDay("2026-10-03")];
  input.items = [];
  const calculation = calculateTrip(input);
  const document = { ...input, id: "test-trip", version: 1, created_at: "", updated_at: "", created_by: "user", calculation } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const save = vi.spyOn(tripApi, "save").mockResolvedValue(document);
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id="test-trip" /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Создать интервал" }));
  const panel = screen.getByRole("dialog");
  expect(nativeSelect(within(panel).getByLabelText("Тип события"))).toHaveValue("");
  expect(within(panel).getByRole("button", { name: "Сохранить" })).toBeDisabled();
  expect(save).not.toHaveBeenCalled();
  await selectBrandOption(user, within(panel).getByLabelText("Тип события"), type);
  await selectBrandOption(user, within(panel).getByLabelText("Подкатегория"), type === "flight" ? "none" : "activity");
  expect(screen.getByRole("dialog", { name: heading })).toBe(panel);
  await user.click(within(panel).getByRole("tab", { name: "Расписание" }));
  const schedule = within(panel.querySelector('[data-editor-section="schedule"]') as HTMLElement);
  expect(nativeSelect(within(schedule.getByRole("group", { name: start })).getByLabelText("Местное время"))).toHaveValue("09:15");
  expect(nativeSelect(within(schedule.getByRole("group", { name: end })).getByLabelText("Местное время"))).toHaveValue("10:45");
  await user.click(within(panel).getByRole("button", { name: "Отмена" }));
  const discard = await screen.findByRole("dialog", { name: "Закрыть без сохранения?" });
  await user.click(within(discard).getByRole("button", { name: "Не сохранять" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});

test("calendar moves keep other item fields and save through the draft session", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  input.end_date = "2026-10-03";
  input.days = [emptyDay("2026-10-01"), emptyDay("2026-10-02"), emptyDay("2026-10-03")];
  input.items = [
    { ...newItem("flight", input.days[0], "RUB", input.start_date), title: "Рейс", start_time: "09:00", end_time: "10:00", unit_price: "100", internal_note: "Сохранить заметку" },
    { ...newItem("hotel", input.days[0], "RUB", input.start_date), title: "Отель", check_out: "2026-10-02", unit_price: "200", check_in_time: "15:00", check_out_time: "11:00" },
  ];
  const asDocument = (value: TripInput, version: number): TripDocument => {
    const calculation = calculateTrip(value);
    return { ...value, id: "move-trip", version, created_at: "", updated_at: "", created_by: "user", calculation, items: value.items.map(item => ({ ...item, ...calculation.items.find(result => result.id === item.id)! })) };
  };
  vi.spyOn(tripApi, "get").mockResolvedValue(asDocument(input, 1));
  const save = vi.spyOn(tripApi, "save").mockImplementation(async (_id, update) => asDocument(update, update.version + 1));
  const user = userEvent.setup();
  render(<TripProvider userId="test-user"><TripEditor id="move-trip" /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Перенести событие" }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1), { timeout: 5000 });
  const flight = save.mock.calls[0][1].items[0];
  expect(flight).toMatchObject({ day_id: input.days[1].id, end_day_id: null, start_time: "11:00", end_time: "12:00", internal_note: "Сохранить заметку", unit_price: "100" });
  await user.click(screen.getByRole("button", { name: "Перенести отель" }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2), { timeout: 5000 });
  const hotel = save.mock.calls[1][1].items[1];
  expect(hotel).toMatchObject({ day_id: input.days[1].id, check_in: "2026-10-02", check_out: "2026-10-03", check_in_time: "15:00", check_out_time: "11:00", unit_price: "200" });
  expect(screen.getByLabelText("Календарь поездки")).toHaveAttribute("data-currency", "RUB");
});

test("airport boundary persists through reopening, follows a moved flight, and disappears with deletion", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  input.end_date = "2026-10-03";
  input.days = [emptyDay("2026-10-01"), emptyDay("2026-10-02"), emptyDay("2026-10-03")];
  input.items = [{ ...newItem("flight", input.days[0], "RUB", input.start_date), title: "Ночной рейс", start_time: "23:00", end_time: "01:00", end_day_id: input.days[1].id, unit_price: "100" }];
  const documentFor = (value: TripInput, version: number): TripDocument => {
    const calculation = calculateTrip(value);
    return { ...value, id: "airport-trip", version, created_at: "", updated_at: "", created_by: "user", calculation, items: value.items.map(item => ({ ...item, ...calculation.items.find(result => result.id === item.id)! })) };
  };
  let persisted = documentFor(input, 1);
  vi.spyOn(tripApi, "get").mockImplementation(async () => persisted);
  const save = vi.spyOn(tripApi, "save").mockImplementation(async (_id, update) => { persisted = documentFor(update, update.version + 1); return persisted; });
  const user = userEvent.setup();
  const view = render(<TripProvider userId="test-user"><TripEditor id="airport-trip" /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Настроить приезд в аэропорт" }));
  const panel = screen.getByRole("dialog");
  expect(nativeSelect(within(panel).getByLabelText("Время приезда"))).toHaveValue("20:00");
  await user.clear(within(panel).getByLabelText("Время приезда"));
  await user.type(within(panel).getByLabelText("Время приезда"), "21:30");
  await user.click(within(panel).getByRole("button", { name: "Сохранить время" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await waitFor(() => expect(persisted.items[0].airport_before_minutes).toBe(90), { timeout: 5000 });
  expect(persisted.items).toHaveLength(1);
  expect(buildCalendarEntries(persisted.days, persisted.items, persisted.days.map(day => day.date)).airportBlocks.find(block => block.airportKind === "before")).toMatchObject({ startMinute: 1290, endMinute: 1380 });
  view.unmount();

  render(<TripProvider userId="test-user"><TripEditor id={persisted.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Настроить приезд в аэропорт" }));
  expect(nativeSelect(within(screen.getByRole("dialog")).getByLabelText("Время приезда"))).toHaveValue("21:30");
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Отмена" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await user.click(screen.getByRole("button", { name: "Перенести событие" }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2), { timeout: 5000 });
  const moved = buildCalendarEntries(persisted.days, persisted.items, persisted.days.map(day => day.date));
  expect(moved.airportBlocks.find(block => block.airportKind === "before")).toMatchObject({ date: "2026-10-02", startMinute: 570, endMinute: 660 });
  expect(moved.airportBlocks.find(block => block.airportKind === "after")).toMatchObject({ date: "2026-10-02", startMinute: 720, endMinute: 780 });
  await user.click(screen.getByRole("button", { name: "Открыть первый пункт" }));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Удалить элемент" }));
  await user.click((await screen.findByText("Удалить элемент?")).closest("[role=dialog]")!.querySelector<HTMLButtonElement>(".danger-button")!);
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await waitFor(() => expect(persisted.items).toHaveLength(0), { timeout: 5000 });
  expect(buildCalendarEntries(persisted.days, persisted.items, persisted.days.map(day => day.date)).airportBlocks).toEqual([]);
}, 15000);

test("flight deletion can be cancelled without losing changes in the panel", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const day = emptyDay("2026-10-01");
  input.start_date = day.date; input.end_date = day.date; input.days = [day]; input.rates = [];
  input.items = [{ ...newItem("flight", day, input.base_currency, day.date), title: "Рейс" }];
  const document = { ...input, id: "delete-flight", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Открыть первый пункт" }));
  const panel = screen.getByRole("dialog", { name: "Редактирование авиаперелёта" });
  await user.click(within(panel).getByText("Маршрут", { selector: "strong" }));
  const title = within(panel).getByLabelText("Название события");
  await user.clear(title); await user.type(title, "Изменённый рейс");
  await user.click(within(panel).getByRole("button", { name: "Удалить элемент" }));
  const confirm = await screen.findByRole("dialog", { name: "Удалить элемент?" });
  expect(within(confirm).getByText(/несохранённые изменения/i)).toBeVisible();
  await user.click(within(confirm).getByRole("button", { name: "Отмена" }));
  expect(nativeSelect(within(screen.getByRole("dialog", { name: "Редактирование авиаперелёта" })).getByLabelText("Название события"))).toHaveValue("Изменённый рейс");
});

test("inline flight deletion asks for confirmation and retains a cancelled edit", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const day = emptyDay("2026-10-01");
  input.start_date = day.date; input.end_date = day.date; input.days = [day]; input.rates = [];
  input.items = [{ ...newItem("flight", day, input.base_currency, day.date), title: "Рейс" }];
  const document = { ...input, id: "inline-delete-flight", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Открыть первый пункт" }));
  expect(screen.getByRole("group", { name: "Сводка события" })).toHaveTextContent("Рейс");
  await user.click(screen.getByText("Маршрут", { selector: "strong" }));
  const title = screen.getByLabelText("Название события");
  await user.clear(title); await user.type(title, "Изменённый рейс");
  await user.click(screen.getByRole("button", { name: "Удалить элемент" }));
  const confirm = screen.getByRole("dialog", { name: "Удалить элемент?" });
  expect(within(confirm).getByText(/несохранённые изменения/i)).toBeVisible();
  await user.click(within(confirm).getByRole("button", { name: "Отмена" }));
  expect(nativeSelect(screen.getByLabelText("Название события"))).toHaveValue("Изменённый рейс");
});

test("settings cannot replace the dirty state of an inline event", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const day = emptyDay("2026-10-01");
  input.start_date = day.date; input.end_date = day.date; input.days = [day]; input.rates = [];
  input.items = [{ ...newItem("flight", day, input.base_currency, day.date), title: "Рейс" }];
  const document = { ...input, id: "inline-form-ownership", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Открыть первый пункт" }));
  await user.click(screen.getByText("Маршрут", { selector: "strong" }));
  const title = screen.getByLabelText("Название события");
  await user.clear(title); await user.type(title, "Черновик рейса");
  fireEvent.click(screen.getByRole("button", { name: document.internal_title, hidden: true }));
  expect(screen.queryByRole("dialog", { name: "Параметры поездки" })).not.toBeInTheDocument();
  expect(screen.getByText("Есть незавершённые изменения в форме")).toBeVisible();
  expect(nativeSelect(title)).toHaveValue("Черновик рейса");
  await user.click(screen.getByRole("button", { name: "Отмена" }));
  expect(screen.getByRole("dialog", { name: "Закрыть без сохранения?" })).toBeVisible();
});

test.each(["inline cancel", "inline close button", "panel cancel", "panel close button", "panel Escape"])(
  "a dirty event survives a declined discard via %s",
  async (action) => {
    const input = structuredClone(vectors.cases[0].input) as TripInput;
    const day = emptyDay("2026-10-01");
    input.start_date = day.date; input.end_date = day.date; input.days = [day]; input.rates = [];
    input.items = [{ ...newItem("flight", day, input.base_currency, day.date), title: "Рейс" }];
    const document = { ...input, id: "discard-flight", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
    vi.spyOn(tripApi, "get").mockResolvedValue(document);
    const save = vi.spyOn(tripApi, "save");
    const user = userEvent.setup();
    render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
    await user.click(await screen.findByRole("button", { name: "Открыть первый пункт" }));
    await user.click(screen.getByText("Маршрут", { selector: "strong" }));
    const title = screen.getByLabelText("Название события");
    await user.clear(title); await user.type(title, "Изменённый рейс");
    const requestClose = async () => {
      if (action === "panel Escape") await user.keyboard("{Escape}");
      else await user.click(screen.getByRole("button", { name: action === "inline close button" || action === "panel close button" ? "Закрыть" : "Отмена" }));
    };
    await requestClose();
    const confirm = await screen.findByRole("dialog", { name: "Закрыть без сохранения?" });
    await user.click(within(confirm).getByRole("button", { name: "Отмена" }));
    expect(nativeSelect(title)).toHaveValue("Изменённый рейс");
    expect(title).toBeVisible();
    await requestClose();
    await user.click(within(await screen.findByRole("dialog", { name: "Закрыть без сохранения?" })).getByRole("button", { name: "Не сохранять" }));
    await waitFor(() => expect(title).not.toBeInTheDocument());
    expect(save).not.toHaveBeenCalled();
  },
);

test("the base currency remains fixed after trip creation", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  input.rates = [{ currency: "USD", rate: "90" }];
  const calculation = calculateTrip(input);
  const document = { ...input, id: "test-trip", version: 1, created_at: "", updated_at: "", created_by: "user", calculation, items: input.items.map(i => ({ ...i, ...calculation.items.find(c => c.id === i.id)! })) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const save = vi.spyOn(tripApi, "save");
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id="test-trip" /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Команды поездки" }));
  await user.click(screen.getByRole("button", { name: "Настройки" }));
  const dialog = screen.getByRole("dialog");
  const currency = within(dialog).getByLabelText("Базовая валюта", { exact: false });
  expect(currency).toHaveAttribute("readonly");
  expect(nativeSelect(currency)).toHaveValue(input.base_currency);
  expect(save).not.toHaveBeenCalled();
});

test("validation marks a different server version stale and does not generate a prompt", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const document = { ...input, id: "validation-trip", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  vi.spyOn(tripApi, "validate").mockResolvedValue({ trip_id: document.id, version: 2, profile: "standard", issues: [{ id: "issue", code: "missing", category: "client", severity: "warning", title: "Описание", message: "Заполните описание", path: "/trip" }] });
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Проверка маршрута" }));
  expect((await screen.findAllByRole("alert")).map(node => node.textContent).join(" ")).toContain("Результат устарел");
  expect(screen.queryByRole("checkbox", { name: "Выбрать: Описание" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Сформировать промпт" })).not.toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

test("validation opens the existing item, reveals its field and displays the issue", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const day = emptyDay("2026-10-01");
  input.start_date = day.date; input.end_date = day.date; input.days = [day]; input.rates = [];
  const flight = { ...newItem("flight", day, input.base_currency, day.date), price_pending: true, included: false };
  input.items = [flight];
  const document = { ...input, id: "validation-field", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const save = vi.spyOn(tripApi, "save").mockImplementation(async (_id, update) => ({ ...document, ...update, version: update.version + 1, calculation: calculateTrip(update) }) as TripDocument);
  vi.spyOn(tripApi, "validate").mockResolvedValue({ trip_id: document.id, version: 1, profile: "standard", issues: [{ id: "issue", code: "price_pending", category: "finance", severity: "warning", title: "Стоимость", message: "Стоимость ожидает уточнения; смета неполная.", recommendation: "Уточните стоимость.", path: "/trip/items/0/price_pending", item_id: flight.id, day_id: day.id }] });
  const user = userEvent.setup();
  render(<TripProvider userId="test-user"><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Проверка маршрута" }));
  await user.click(await screen.findByRole("button", { name: "Перейти к замечанию: Стоимость" }));
  const dialog = await screen.findByRole("dialog");
  const field = dialog.querySelector<HTMLInputElement>('[name="unit_price"]')!;
  await waitFor(() => expect(field).toHaveFocus());
  expect(field).toBeVisible();
  expect(within(field.closest(".field") as HTMLElement).getByText("Стоимость ожидает уточнения; смета неполная.")).toBeVisible();
  expect(field).toHaveAccessibleDescription(/Смета неполная.*Уточните стоимость/s);
  await user.click(within(dialog).getByRole("tab", { name: "Основное" }));
  expect(field).not.toBeVisible();
  await user.click(within(dialog).getByRole("tab", { name: "Стоимость" }));
  expect(field).toBeVisible();
  await user.clear(field); await user.type(field, "100");
  await selectBrandOption(user, within(dialog).getByLabelText("Статус стоимости"), "known");
  expect(await within(dialog).findByText(/Замечание относится к сохранённой версии/)).toBeVisible();
  expect(field).not.toHaveAccessibleDescription(/Уточните стоимость/);
  await user.click(within(dialog).getByRole("button", { name: "Сохранить" }));
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
  expect(screen.getByRole("button", { name: "Проверка маршрута · устарела" })).toBeVisible();
  await waitFor(() => expect(save).toHaveBeenCalled(), { timeout: 5000 });
  expect(save.mock.calls[0][1].items[0]).toMatchObject({ unit_price: "100", price_pending: false });
});

test.each([
  ["stages/1", "stage-1", "Начало этапа 1"],
  ["stages/1/notes", "stage-1", "Описание этапа 1"],
  ["stages/1/end_time", null, "Окончание этапа 2"],
  ["stages", null, null],
])("validation follows %s using a stable stage identity when available", async (path, stageId, label) => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const day = emptyDay("2026-10-01");
  input.start_date = day.date; input.end_date = day.date; input.days = [day]; input.rates = [];
  const flight = { ...newItem("flight", day, input.base_currency, day.date), stages: [
    { id: "stage-1", title: "Первый", start_time: "10:00", end_time: "11:00", notes: "" },
    { id: "stage-2", title: "Второй", start_time: "10:30", end_time: "11:30", notes: "" },
  ] };
  input.items = [flight];
  const document = { ...input, id: "validation-stage", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  vi.spyOn(tripApi, "validate").mockResolvedValue({ trip_id: document.id, version: 1, profile: "standard", issues: [{ id: "stage-issue", code: "stage_overlap", category: "schedule", severity: "warning", title: "Пересечение этапов", message: "Время этапов пересекается.", path: `/trip/items/0/${path}`, stage_id: stageId }] });
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Проверка маршрута" }));
  const issueLink = await screen.findByRole("button", { name: "Перейти к замечанию: Пересечение этапов" });
  await user.click(issueLink);
  const dialog = await screen.findByRole("dialog");
  const message = await within(dialog).findByText("Время этапов пересекается.");
  const target = label ? within(dialog).getByLabelText(label) : message.closest("[role=status]");
  await waitFor(() => expect(target).toHaveFocus());
  expect(target).toBeVisible();
  if (label) expect(target).toHaveAccessibleDescription("Предупреждение Время этапов пересекается.");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
  expect(issueLink).toHaveFocus();
});

test("validation focuses the missing rate instead of the item currency", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const day = emptyDay("2026-10-01");
  input.start_date = day.date; input.end_date = day.date; input.days = [day]; input.rates = [];
  const flight = { ...newItem("flight", day, input.base_currency, day.date), currency: "USD", unit_price: "100" };
  input.items = [flight];
  const calculation = calculateTrip({ ...input, rates: [{ currency: "USD", rate: "90" }] });
  const document = { ...input, id: "validation-rate", version: 1, created_at: "", updated_at: "", created_by: "user", calculation } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  vi.spyOn(tripApi, "validate").mockResolvedValue({ trip_id: document.id, version: 1, profile: "standard", issues: [{ id: "rate", code: "missing_exchange_rate", category: "finance", severity: "error", title: "Валютный курс", message: "Не указан валютный курс.", path: "/trip/items/0/currency", item_id: flight.id }] });
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Проверка маршрута" }));
  await user.click(await screen.findByRole("button", { name: "Перейти к замечанию: Валютный курс" }));
  const dialog = await screen.findByRole("dialog");
  const rate = within(dialog).getByLabelText("Курс USD");
  await waitFor(() => expect(rate).toHaveFocus());
  expect(rate).toHaveAccessibleDescription(/Не указан валютный курс/);
});

test.each([
  ["/trip/client_title", "Параметры поездки", "Название для клиента"],
  ["/trip/cover_photo_id", "Параметры поездки", "Фото обложки"],
  ["/trip/days/0/title", "Детали дня", "Название дня"],
])("validation opens and describes %s", async (path, dialogName, fieldLabel) => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const document = { ...input, id: "validation-details", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  vi.spyOn(tripApi, "validate").mockResolvedValue({ trip_id: document.id, version: 1, profile: "standard", issues: [{ id: "issue", code: "missing_title", category: "client", severity: "info", title: "Название", message: "Добавьте название.", path }] });
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Проверка маршрута" }));
  await user.click(await screen.findByRole("button", { name: "Перейти к замечанию: Название" }));
  const field = within(await screen.findByRole("dialog", { name: dialogName })).getByLabelText(fieldLabel);
  await waitFor(() => expect(field).toHaveFocus());
  expect(field).toHaveAccessibleDescription(/Добавьте название/);
});

test.each([null, "b5dfc30d-43e3-40e3-ba5e-d044fc782e0b"])("unapplied imports link to source %s instead of opening an unrelated saved item", async (draftId) => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const document = { ...input, id: "validation-unapplied-source", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input), unapplied_import_id: draftId } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  vi.spyOn(tripApi, "validate").mockResolvedValue({ trip_id: document.id, version: 1, profile: "standard", issues: [{ id: "import", code: "unapplied_unknown_item_type", category: "import", severity: "error", title: "Данные не применены при импорте", message: "Исходное значение сохранено в черновике импорта.", path: "/trip/items/0/type" }] });
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Проверка маршрута" }));
  const issue = (await screen.findAllByText("Данные не применены при импорте")).map(node => node.closest("li")).find(Boolean)!;
  expect(within(issue).getByRole("link", { name: "Открыть исходный JSON и отчёт" })).toHaveAttribute("href", draftId ? `/admin/trips#import-draft-${draftId}` : "/admin/trips#import-drafts-title");
  if (draftId) expect(issue).toHaveTextContent(draftId);
  expect(within(issue).queryByRole("button", { name: /Перейти к замечанию/ })).not.toBeInTheDocument();
});

test("validation mutations wait for rechecking before using the refreshed result", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const document = { ...input, id: "validation-check-in-flight", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  const result: TripValidation = { trip_id: document.id, version: 1, profile: "standard", issues: [
    { id: "active", code: "missing_client_title", category: "client", severity: "info", title: "Название", message: "Добавьте название.", path: "/trip/client_title" },
    { id: "ignored", code: "missing_cover", category: "client", severity: "info", title: "Обложка", message: "Добавьте обложку.", path: "/trip/cover_photo_id", ignored: true },
  ] };
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  let finishCheck!: (value: TripValidation) => void;
  const recheck = new Promise<TripValidation>(resolve => { finishCheck = resolve; });
  const validate = vi.spyOn(tripApi, "validate").mockResolvedValueOnce(result).mockReturnValueOnce(recheck);
  const ignore = vi.spyOn(tripApi, "ignoreValidationIssue");
  const restore = vi.spyOn(tripApi, "restoreValidationIssue");
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Проверка маршрута" }));
  await user.click(await screen.findByRole("button", { name: "Пропустить: Название" }));
  await user.type(screen.getByRole("textbox", { name: "Причина пропуска: Название" }), "Позже");
  await user.click(screen.getByRole("button", { name: "Проверить снова" }));
  expect(validate).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("button", { name: "Подтвердить пропуск" })).toBeDisabled();
  await user.click(within(screen.getByRole("navigation", { name: "Список замечаний" })).getByRole("button", { name: /Обложка/ }));
  expect(screen.getByRole("button", { name: "Восстановить: Обложка" })).toBeDisabled();
  expect(ignore).not.toHaveBeenCalled();
  expect(restore).not.toHaveBeenCalled();
  await act(async () => finishCheck({ ...result, issues: result.issues.slice(1) }));
  expect(screen.queryByRole("button", { name: "Пропустить: Название" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Восстановить: Обложка" })).toBeEnabled();
});

test("a changed validation decision keeps the old report stale until refresh succeeds", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const document = { ...input, id: "validation-refresh-failed", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  const result: TripValidation = { trip_id: document.id, version: 1, profile: "standard", issues: [
    { id: "title", code: "missing_client_title", category: "client", severity: "info", title: "Название", message: "Добавьте название.", path: "/trip/client_title" },
    { id: "cover", code: "missing_cover", category: "client", severity: "info", title: "Обложка", message: "Добавьте обложку.", path: "/trip/cover_photo_id" },
  ] };
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  vi.spyOn(tripApi, "validate").mockResolvedValueOnce(result).mockRejectedValueOnce(new Error("GET failed")).mockResolvedValueOnce({ ...result, issues: result.issues.slice(1) });
  let finishIgnore!: (version: { version: number }) => void;
  vi.spyOn(tripApi, "ignoreValidationIssue").mockReturnValue(new Promise(resolve => { finishIgnore = resolve; }));
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Проверка маршрута" }));
  await user.click(within(screen.getByRole("navigation", { name: "Список замечаний" })).getByRole("button", { name: /Обложка/ }));
  const selected = await screen.findByRole("checkbox", { name: "Выбрать: Обложка" });
  await user.click(selected);
  const generate = screen.getByRole("button", { name: "Сформировать промпт" });
  await user.click(generate);
  const copy = screen.getByRole("button", { name: "Скопировать промпт" });
  await user.click(within(screen.getByRole("navigation", { name: "Список замечаний" })).getByRole("button", { name: /Название/ }));
  await user.click(screen.getByRole("button", { name: "Пропустить: Название" }));
  await user.type(screen.getByRole("textbox", { name: "Причина пропуска: Название" }), "Позже");
  await user.click(screen.getByRole("button", { name: "Подтвердить пропуск" }));
  expect(generate).toBeDisabled();
  expect(copy).toBeDisabled();
  await act(async () => finishIgnore({ version: document.version }));
  expect((await screen.findAllByRole("alert")).map(node => node.textContent).join(" ")).toContain("Не удалось проверить маршрут");
  expect(screen.getByText(/Результат устарел/)).toBeVisible();
  expect(selected).toBeChecked();
  expect(generate).toBeDisabled();
  expect(copy).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Проверить снова" }));
  await waitFor(() => expect(screen.queryByText(/Результат устарел/)).not.toBeInTheDocument());
  expect(screen.queryByRole("button", { name: "Пропустить: Название" })).not.toBeInTheDocument();
});

test("a late validation response cannot overwrite the report after restoring a route", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const document = { ...input, id: "validation-after-restore", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  const initial: TripValidation = { trip_id: document.id, version: 1, profile: "standard", issues: [] };
  const fresh: TripValidation = { ...initial, version: 2, issues: [{ id: "fresh", code: "missing_cover", category: "client", severity: "info", title: "Обложка восстановленной поездки", message: "Добавьте обложку.", path: "/trip/cover_photo_id" }] };
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  vi.spyOn(reimportApi, "backups").mockResolvedValue([{ id: "backup", trip_version: 1, created_at: "2026-10-01" }]);
  let finishRestore!: (value: ReimportResult) => void;
  const restore = vi.spyOn(reimportApi, "restore").mockReturnValue(new Promise(resolve => { finishRestore = resolve; }));
  let finishOldCheck!: (value: TripValidation) => void;
  const oldCheck = new Promise<TripValidation>(resolve => { finishOldCheck = resolve; });
  const validate = vi.spyOn(tripApi, "validate").mockResolvedValueOnce(initial).mockReturnValueOnce(oldCheck).mockResolvedValueOnce(fresh);
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Проверка маршрута" }));
  await user.click(await screen.findByRole("button", { name: "Загрузить исправленный JSON" }));
  const dialog = screen.getByRole("dialog", { name: "Обновление маршрута" });
  await selectBrandOption(user, await within(dialog).findByRole("combobox", { name: "Резервная версия" }), "backup");
  await user.click(within(dialog).getByRole("button", { name: "Восстановить прежнюю версию" }));
  await user.click(within(dialog).getByRole("button", { name: "Подтвердить восстановление" }));
  expect(restore).toHaveBeenCalledTimes(1);
  await user.click(within(dialog).getByRole("button", { name: "Закрыть" }));
  await user.click(screen.getByRole("button", { name: "Проверить снова" }));
  expect(validate).toHaveBeenCalledTimes(2);
  await act(async () => finishRestore({ trip: { ...document, version: 2 }, backup_snapshot_id: "latest-backup" }));
  expect((await screen.findAllByText("Обложка восстановленной поездки")).some(node => node.closest("li"))).toBe(true);
  await act(async () => finishOldCheck(initial));
  expect(screen.getAllByText("Обложка восстановленной поездки").some(node => node.closest("li"))).toBe(true);
  expect(screen.queryByText(/Результат устарел/)).not.toBeInTheDocument();
});

test("validation navigation preserves an open unsaved item form", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const document = { ...input, id: "validation-dirty", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  const item = input.items[0];
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  vi.spyOn(tripApi, "validate").mockResolvedValue({ trip_id: document.id, version: 1, profile: "standard", issues: [{ id: "issue", code: "zero_price", category: "finance", severity: "warning", title: "Цена", message: "Указана нулевая цена услуги.", path: "/trip/items/0/unit_price", item_id: item.id }] });
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Проверка маршрута" }));
  const navigate = await screen.findByRole("button", { name: "Перейти к замечанию: Цена" });
  await user.click(screen.getByRole("button", { name: "Открыть первый пункт" }));
  const panel = await screen.findByRole("dialog");
  await user.click(within(panel).getByText("Маршрут", { selector: "strong" }));
  const title = within(panel).getByLabelText("Название события");
  await user.clear(title); await user.type(title, "Несохранённое название");
  fireEvent.click(navigate);
  expect(nativeSelect(title)).toHaveValue("Несохранённое название");
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});

test("validation focuses the transport departure picker", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const day = emptyDay("2026-10-01");
  input.start_date = day.date; input.end_date = day.date; input.days = [day]; input.rates = [];
  const item = newItem("train_bus", day, input.base_currency, day.date);
  input.items = [item];
  const document = { ...input, id: "validation-unavailable", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  vi.spyOn(tripApi, "validate").mockResolvedValue({ trip_id: document.id, version: 1, profile: "standard", issues: [{ id: "issue", code: "missing_departure_label", category: "completeness", severity: "warning", title: "Точка отправления", message: "Не указана точка отправления.", path: "/trip/items/0/departure_label", item_id: item.id }] });
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Проверка маршрута" }));
  await user.click(await screen.findByRole("button", { name: "Перейти к замечанию: Точка отправления" }));
  const dialog = await screen.findByRole("dialog");
  await waitFor(() => expect(within(dialog).getByRole("combobox", { name: "Выбрать: точка отправления" })).toHaveFocus());
  expect(within(dialog).getByText("Не указана точка отправления.")).toBeVisible();
});

test("validation explains when a reported field is unavailable in the item form", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const day = emptyDay("2026-10-01");
  input.start_date = day.date; input.end_date = day.date; input.days = [day]; input.rates = [];
  const item = { ...newItem("activity", day, input.base_currency, day.date), calculation_mode: "fixed" as const, participants_override: input.participants + 1 };
  input.items = [item];
  const calculation = calculateTrip({ ...input, items: [{ ...item, participants_override: null }] });
  const document = { ...input, id: "validation-hidden-field", version: 1, created_at: "", updated_at: "", created_by: "user", calculation } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  vi.spyOn(tripApi, "validate").mockResolvedValue({ trip_id: document.id, version: 1, profile: "standard", issues: [{ id: "issue", code: "too_many_participants", category: "finance", severity: "error", title: "Участники", message: "Участников события больше, чем участников поездки.", path: "/trip/items/0/participants_override", item_id: item.id }] });
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Проверка маршрута" }));
  await user.click(await screen.findByRole("button", { name: "Перейти к замечанию: Участники" }));
  const dialog = await screen.findByRole("dialog");
  expect(await within(dialog).findByText(/Это поле недоступно в текущей форме события/)).toHaveTextContent("Участников события больше, чем участников поездки.");
});

test("export refuses a snapshot from a different version", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const document = { ...input, id: "snapshot-trip", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  vi.spyOn(tripApi, "validate").mockResolvedValue({ trip_id: document.id, version: 1, profile: "standard", issues: [] });
  vi.spyOn(tripApi, "exportSnapshot").mockResolvedValue({ snapshot_id: "snapshot", version: 2, trip: input });
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Проверка маршрута" }));
  await user.click(await screen.findByRole("button", { name: "Скачать внутренний JSON (содержит приватные данные)" }));
  expect((await screen.findAllByRole("alert")).map(node => node.textContent).join(" ")).toContain("Версия маршрута изменилась");
});

test("opens the same account's local document while the server GET is pending", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const day = emptyDay("2026-10-01");
  input.days = [day]; input.start_date = day.date; input.end_date = day.date; input.items = [];
  input.internal_note = "Последняя локальная правка";
  const document = { ...input, id: "local-before-get", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  const storage = await import("@/lib/draft-storage");
  vi.spyOn(storage, "openStorage").mockResolvedValue({ initial: { document, draft: input, dirty: true, revision: 1, pending: null, forms: {} }, write: vi.fn().mockResolvedValue(undefined), release: vi.fn() });
  vi.spyOn(tripApi, "get").mockImplementation(() => new Promise(() => {}));
  history.replaceState(null, "", `/admin/trips/${document.id}?section=notes`);
  render(<TripProvider userId="local-test-user"><TripEditor id={document.id} /></TripProvider>);
  expect(nativeSelect(await screen.findByLabelText("Внутренняя заметка поездки", {}, { timeout: 3000 }))).toHaveValue("Последняя локальная правка");
  expect(screen.getAllByRole("status").length).toBeGreaterThan(0);
  draftSession.closeDrafts(false);
});

test("a canceled route load does not invalidate a recovered draft's access check", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const document = { ...input, id: "canceled-local-load", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  const storage = await import("@/lib/draft-storage");
  let releaseStorage!: (value: Awaited<ReturnType<typeof storage.openStorage>>) => void;
  const open = vi.spyOn(storage, "openStorage").mockReturnValue(new Promise(resolve => { releaseStorage = resolve; }));
  let respond!: (value: TripDocument) => void;
  const get = vi.spyOn(tripApi, "get").mockImplementationOnce(() => new Promise(resolve => { respond = resolve; }))
    .mockImplementation(() => new Promise(() => {}));
  const first = render(<TripProvider userId="canceled-user"><TripEditor id={document.id} /></TripProvider>);
  await waitFor(() => expect(open).toHaveBeenCalled());
  first.unmount();
  await act(async () => {
    releaseStorage({ initial: { document, draft: input, dirty: false, revision: 1, pending: null, forms: {} }, write: vi.fn().mockResolvedValue(undefined), release: vi.fn() });
  });
  expect(get).toHaveBeenCalledTimes(1);
  render(<TripProvider userId="canceled-user"><TripEditor id={document.id} /></TripProvider>);
  await screen.findByText(/Локальная версия на устройстве/);
  await act(async () => { respond(document); });
  expect(screen.getByTestId("draft-status")).toHaveTextContent("Сохранено");
  expect(screen.queryByText("Session closed.")).not.toBeInTheDocument();
});

test("retrying a failed access check loads the server review for a saved draft", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const document = { ...input, id: "retry-local-access", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  const storage = await import("@/lib/draft-storage");
  vi.spyOn(storage, "openStorage").mockResolvedValue({ initial: { document, draft: input, dirty: false, revision: 1, pending: null, forms: {} }, write: vi.fn().mockResolvedValue(undefined), release: vi.fn() });
  const get = vi.spyOn(tripApi, "get").mockRejectedValueOnce(new Error("Временная ошибка проверки доступа")).mockResolvedValue(document);
  const validate = vi.spyOn(tripApi, "validate").mockResolvedValue({ trip_id: document.id, profile: "standard", version: document.version, checked_at: "2026-10-01T10:00:00Z", issues: [], fixed_issues: [] });
  history.replaceState(null, "", `/admin/trips/${document.id}?section=review`);
  render(<TripProvider userId="retry-user"><TripEditor id={document.id} /></TripProvider>);
  expect(await screen.findByText("Временная ошибка проверки доступа")).toBeVisible();
  expect(validate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Повторить" }));
  expect(await screen.findByText("Замечаний не найдено.")).toBeVisible();
  expect(validate).toHaveBeenCalledWith(document.id);
  expect(get).toHaveBeenCalledTimes(2);
  expect(screen.queryByText("Временная ошибка проверки доступа")).not.toBeInTheDocument();
});

test.each([401, 403, 404])("hides a local document after access denial %s", async status => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const day = emptyDay("2026-10-01");
  input.days = [day]; input.start_date = day.date; input.end_date = day.date; input.items = [];
  input.internal_note = "Private local value";
  const document = { ...input, id: `access-${status}`, version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  const storage = await import("@/lib/draft-storage");
  const { ApiError } = await import("@/lib/api");
  vi.spyOn(storage, "openStorage").mockResolvedValue({ initial: { document, draft: input, dirty: true, revision: 1, pending: null, forms: {} }, write: vi.fn().mockResolvedValue(undefined), release: vi.fn() });
  let reject!: (error: Error) => void;
  vi.spyOn(tripApi, "get").mockImplementation(() => new Promise((_, fail) => { reject = fail; }));
  const save = vi.spyOn(tripApi, "save");
  history.replaceState(null, "", `/admin/trips/${document.id}?section=notes`);
  render(<TripProvider userId={`access-user-${status}`}><TripEditor id={document.id} /></TripProvider>);
  expect(await screen.findByDisplayValue("Private local value")).toBeVisible();
  await act(async () => { reject(new ApiError(status, "DENIED", "denied")); });
  await waitFor(() => expect(screen.queryByDisplayValue("Private local value")).not.toBeInTheDocument());
  expect(screen.getByRole("alert")).toBeVisible();
  if (status === 401) expect(screen.getByRole("link", { name: /войдите снова/i })).toHaveAttribute("href", "/admin/login");
  expect(save).not.toHaveBeenCalled();
});

test("reports a local storage read error without substituting an empty trip", async () => {
  const storage = await import("@/lib/draft-storage");
  vi.spyOn(storage, "openStorage").mockRejectedValue(new Error("IndexedDB unavailable"));
  const get = vi.spyOn(tripApi, "get");
  render(<TripProvider userId="storage-error"><TripEditor id="missing-local" /></TripProvider>);
  expect(await screen.findByRole("alert")).toHaveTextContent(/черновик на устройстве/i);
  expect(screen.getByRole("button", { name: "Повторить" })).toBeVisible();
  expect(get).not.toHaveBeenCalled();
  expect(screen.queryByRole("navigation", { name: "Разделы поездки" })).not.toBeInTheDocument();
});

test("ignores a delayed first GET after the account session closes", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const document = { ...input, id: "stale-first-get", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  const storage = await import("@/lib/draft-storage");
  vi.spyOn(storage, "openStorage").mockResolvedValue({ write: vi.fn().mockResolvedValue(undefined), release: vi.fn() });
  let resolve!: (value: TripDocument) => void;
  vi.spyOn(tripApi, "get").mockImplementation(() => new Promise(done => { resolve = done; }));
  const open = vi.spyOn(draftSession, "openDraft");
  const view = render(<TripProvider userId="old-account"><TripEditor id={document.id} /></TripProvider>);
  await waitFor(() => expect(resolve).toBeTypeOf("function"));
  draftSession.closeDrafts(false);
  view.unmount();
  await act(async () => { resolve(document); await Promise.resolve(); });
  expect(open).not.toHaveBeenCalled();
});

test("workspace keeps save state and undo actions in the compact header", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  const document = { ...input, id: "compact-toolbar", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  const status = await screen.findByTestId("draft-status");
  const header = status.closest("header");
  expect(header).not.toBeNull();
  expect(within(header!).getByRole("button", { name: "Отменить изменение" })).toBeInTheDocument();
  expect(within(header!).getByRole("button", { name: "Повторить изменение" })).toBeInTheDocument();
});

test("client workspace keeps draft controls in its header", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  input.items = [{ ...input.items[0], price_pending: true, included: false }];
  const document = { ...input, id: "client-toolbar", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  history.replaceState(null, "", `/admin/trips/${document.id}?section=client`);
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  const status = await screen.findByTestId("draft-status");
  await waitFor(() => expect(status.closest("header")).not.toBeNull());
  expect(status).toHaveAccessibleName();
  expect(status).not.toHaveTextContent(/\S/);
  expect(within(status.closest("header")!).queryByRole("button", { name: /\u0421\u043c\u0435\u0442\u0430 \u043d\u0435\u043f\u043e\u043b\u043d\u0430\u044f|\u041f\u0440\u043e\u0432\u0435\u0440\u043a\u0430 \u043c\u0430\u0440\u0448\u0440\u0443\u0442\u0430/ })).not.toBeInTheDocument();
  expect(within(status.closest("header")!).getByRole("button", { name: "Отменить изменение" })).toBeInTheDocument();
});

test("pending price warning in the header opens the budget", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  input.items = [{ ...input.items[0], price_pending: true, included: false }];
  const document = { ...input, id: "pending-budget-link", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  const warning = await screen.findByRole("button", { name: /Смета неполная/ });
  expect(warning.closest("header")).not.toBeNull();
  await user.click(warning);
  expect(screen.getByRole("region", { name: "Бюджет поездки" })).toBeVisible();
});


test("calendar date jump stays in calendar while heading opens day", async () => {
  const input = structuredClone(vectors.cases[0].input) as TripInput;
  input.days = [emptyDay("2026-10-01"), emptyDay("2026-10-02")];
  input.start_date = input.days[0].date; input.end_date = input.days[1].date; input.items = []; input.rates = [];
  const document = { ...input, id: "jump-sections", version: 1, created_at: "", updated_at: "", created_by: "user", calculation: calculateTrip(input) } as TripDocument;
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  history.replaceState(null, "", `/admin/trips/${document.id}?section=calendar`);
  render(<TripProvider><TripEditor id={document.id} /></TripProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Jump second day" }));
  expect(new URLSearchParams(location.search).get("section")).toBe("calendar");
  expect(new URLSearchParams(location.search).get("day")).toBe(input.days[1].id);
  fireEvent.click(screen.getByRole("button", { name: /\u0412\u044b\u0431\u0440\u0430\u0442\u044c \u0432\u0442\u043e\u0440\u043e\u0439 \u0434\u0435\u043d\u044c/ }));
  expect(new URLSearchParams(location.search).get("section")).toBe("day");
});
