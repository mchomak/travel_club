import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { closeDrafts } from "@/lib/draft-session";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TripEditor } from "./trip-editor";
import { TripProvider } from "./ui";
import { tripApi } from "@/lib/trips";
import { calculateTrip } from "@/lib/pricing";
import { emptyDay, newItem } from "@/lib/trip-ui";
import type { TripDocument, TripInput } from "@/lib/contracts";
import { vectors } from "../../test-fixtures";
const navigation = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation }));
vi.mock("@/lib/use-maps-config", () => ({ useMapsConfig: () => ({ config: { maps_key: null, search_enabled: false, routing_enabled: false }, error: null, retry: vi.fn() }) }));
beforeEach(() => { vi.stubGlobal("indexedDB", new IDBFactory()); vi.stubGlobal("IDBKeyRange", IDBKeyRange); });
afterEach(() => { closeDrafts(); cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); navigation.push.mockReset(); history.replaceState(null, "", "/"); });
function fixture() {
  const trip = structuredClone(vectors.cases[0].input) as TripInput;
  trip.days = [emptyDay("2026-10-01"), emptyDay("2026-10-02")];
  trip.start_date = trip.days[0].date; trip.end_date = trip.days[1].date;
  trip.items = [{ ...newItem("activity", trip.days[0], trip.base_currency, trip.start_date), title: "Музей", internal_note: "Исходная заметка" }];
  return { ...trip, id: "builder", version: 1, created_by: "user", created_at: "", updated_at: "", calculation: calculateTrip(trip) } as TripDocument;
}

test("day planning keeps the calendar, day program and map available", async () => {
  const document = fixture();
  history.replaceState(null, "", `/admin/trips/builder?section=calendar&day=${document.days[0].id}`);
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id="builder" /></TripProvider>);
  expect(await screen.findByRole("region", { name: "\u041a\u0430\u043b\u0435\u043d\u0434\u0430\u0440\u044c \u043f\u043e\u0435\u0437\u0434\u043a\u0438" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "\u0414\u0435\u043d\u044c" }));
  expect(screen.getByRole("navigation", { name: "\u0414\u043d\u0438 \u043f\u043e\u0435\u0437\u0434\u043a\u0438" })).toBeVisible();
  expect(screen.getByRole("region", { name: "\u041f\u0440\u043e\u0433\u0440\u0430\u043c\u043c\u0430 \u0434\u043d\u044f" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "\u041a\u0430\u0440\u0442\u0430" }));
  expect(screen.getByRole("region", { name: "\u041a\u0430\u0440\u0442\u0430 \u0434\u043d\u044f" })).toBeVisible();
});

test("browser back is not held hostage by a pending save", async () => {
  const document = fixture();
  history.replaceState({ previous: true }, "", "/admin/trips");
  history.pushState({ builder: true }, "", "/admin/trips/builder?section=budget");
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const save = vi.spyOn(tripApi, "save").mockImplementation(() => new Promise(() => {}));
  render(<TripProvider userId="test-user"><TripEditor id="builder" /></TripProvider>);
  fireEvent.change(await screen.findByLabelText("Наценка, %"), { target: { value: "10" } });
  await waitFor(() => expect(save).toHaveBeenCalledOnce(), { timeout: 5000 });
  history.back();
  await waitFor(() => expect(location.pathname).toBe("/admin/trips"));
});

test.each(["\u0414\u0435\u043d\u044c", "\u041a\u0430\u0440\u0442\u0430"])("%s reuses the draft without waiting for PUT", async action => {
  const document = fixture();
  history.replaceState(null, "", "/admin/trips/builder?section=budget");
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const save = vi.spyOn(tripApi, "save").mockImplementation(() => new Promise(() => {}));
  const user = userEvent.setup();
  render(<TripProvider userId={`test-${action}`}><TripEditor id="builder" /></TripProvider>);
  fireEvent.change(await screen.findByLabelText("\u041d\u0430\u0446\u0435\u043d\u043a\u0430, %"), { target: { value: "17" } });
  await waitFor(() => expect(save).toHaveBeenCalledOnce(), { timeout: 5000 });
  await user.click(screen.getByRole("button", { name: action }));
  await user.click(screen.getByRole("button", { name: "\u0411\u044e\u0434\u0436\u0435\u0442" }));
  expect(screen.getByLabelText("\u041d\u0430\u0446\u0435\u043d\u043a\u0430, %")).toHaveValue("17");
  expect(screen.queryByText("\u0421\u043e\u0445\u0440\u0430\u043d\u0435\u043d\u043e")).not.toBeInTheDocument();
  expect(save).toHaveBeenCalledOnce();
}, 10000);

test("builder resumes URL day, keeps form input across stage switches and reuses one fetched draft", async () => {
  const document = fixture(); history.replaceState(null, "", `/admin/trips/builder?section=day&day=${document.days[0].id}`);
  const get = vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const user = userEvent.setup(); render(<TripProvider><TripEditor id="builder" /></TripProvider>);
  expect(await screen.findByRole("navigation", { name: "Разделы поездки" })).toBeVisible();
  expect(screen.getByRole("region", { name: "Программа дня" })).toBeVisible();
  await user.click(within(screen.getByRole("region", { name: "Программа дня" })).getByRole("button", { name: /Музей/ }));
  await user.click(within(screen.getByRole("dialog")).getByText("Маршрут", { selector: "strong" }));
  const title = within(screen.getByRole("dialog")).getByLabelText("Название события");
  await user.clear(title); await user.type(title, "Новый музей");
  // A stage selection must never unmount an unfinished modal.
  screen.getByText(/Бюджет/).closest("button")!.click();
  expect(title).toHaveValue("Новый музей");
  expect(screen.queryByText("Сохранено")).not.toBeInTheDocument();
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Сохранить" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await user.click(screen.getByRole("button", { name: "Бюджет" }));
  await user.click(screen.getByRole("button", { name: "День" }));
  expect(within(screen.getByRole("region", { name: "Программа дня" })).getByText("Новый музей")).toBeVisible();
  expect(get).toHaveBeenCalledOnce();
  expect(new URL(location.href).searchParams.get("section")).toBe("day");
});


test("client preview keeps the confirmed revision while a failed draft is retried", async () => {
  const document = fixture();
  history.replaceState(null, "", "/admin/trips/builder?section=budget");
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  let rejectFirst!: (reason: Error) => void;
  const save = vi.spyOn(tripApi, "save").mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectFirst = reject; })).mockImplementation(async (_id, update) => ({ ...document, ...update, version: update.version + 1, calculation: calculateTrip(update) }) as TripDocument);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status: 404 })));
  const user = userEvent.setup();
  render(<TripProvider userId="preview-retry"><TripEditor id="builder" /></TripProvider>);
  fireEvent.change(await screen.findByLabelText("\u041d\u0430\u0446\u0435\u043d\u043a\u0430, %"), { target: { value: "17" } });
  await waitFor(() => expect(save).toHaveBeenCalledOnce(), { timeout: 5000 });
  await user.click(screen.getByRole("button", { name: "\u041a\u043b\u0438\u0435\u043d\u0442\u0441\u043a\u0430\u044f \u0440\u0435\u0434\u0430\u043a\u0446\u0438\u044f" }));
  rejectFirst(new Error("save failed"));
  expect(await screen.findByText("save failed", {}, { timeout: 5000 })).toBeVisible();
  const preview = screen.getByRole("link", { name: /Предпросмотр/ });
  expect(preview).toHaveAttribute("href", expect.stringContaining("expected_version=1"));
  expect(preview).toHaveAttribute("target", "_blank");
  expect(preview).toHaveAttribute("title", "Откроется сохранённая версия");
  await user.click(within(screen.getByText("save failed").closest("[role=alert]")!).getByRole("button", { name: "\u041f\u043e\u0432\u0442\u043e\u0440\u0438\u0442\u044c" }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2), { timeout: 5000 });
  expect(save.mock.calls[1][1]).toMatchObject({ pricing_percent: "17", version: 1 });
}, 15000);

test("preview stays on the confirmed version until both edits are acknowledged", async () => {
  const document = fixture();
  history.replaceState(null, "", "/admin/trips/builder?section=budget");
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status: 404 })));
  const releases: ((value: TripDocument) => void)[] = [];
  const save = vi.spyOn(tripApi, "save").mockImplementation(() => new Promise(resolve => releases.push(resolve)));
  const user = userEvent.setup();
  render(<TripProvider userId="preview-pending"><TripEditor id="builder" /></TripProvider>);
  fireEvent.change(await screen.findByLabelText("\u041d\u0430\u0446\u0435\u043d\u043a\u0430, %"), { target: { value: "10" } });
  await waitFor(() => expect(save).toHaveBeenCalledOnce(), { timeout: 5000 });
  await user.click(screen.getByRole("button", { name: "\u041a\u043b\u0438\u0435\u043d\u0442\u0441\u043a\u0430\u044f \u0440\u0435\u0434\u0430\u043a\u0446\u0438\u044f" }));
  const preview = screen.getByRole("link", { name: /Предпросмотр/ });
  expect(preview).toHaveAttribute("href", expect.stringContaining("expected_version=1"));
  expect(preview).toHaveAttribute("target", "_blank");
  expect(preview).toHaveAttribute("title", "Откроется сохранённая версия");
  await user.click(screen.getByRole("button", { name: /\u0412\u0435\u0440\u043d\u0443\u0442\u044c\u0441\u044f \u043a \u043c\u0430\u0440\u0448\u0440\u0443\u0442\u0443/ }));
  fireEvent.change(screen.getByLabelText("\u041d\u0430\u0446\u0435\u043d\u043a\u0430, %"), { target: { value: "20" } });
  const first = save.mock.calls[0][1];
  releases[0]({ ...document, ...first, version: 2, calculation: calculateTrip(first) } as TripDocument);
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(screen.queryByText("\u0421\u043e\u0445\u0440\u0430\u043d\u0435\u043d\u043e")).not.toBeInTheDocument();
  expect(save.mock.calls[1][1]).toMatchObject({ pricing_percent: "20", version: 2 });
  const second = save.mock.calls[1][1];
  releases[1]({ ...document, ...second, version: 3, calculation: calculateTrip(second) } as TripDocument);
  await waitFor(() => expect(screen.getByTestId("draft-status")).toHaveTextContent("\u0421\u043e\u0445\u0440\u0430\u043d\u0435\u043d\u043e"));
  await user.click(screen.getByRole("button", { name: "Клиентская редакция" }));
  expect(screen.getByRole("link", { name: /Предпросмотр/ })).toHaveAttribute("href", expect.stringContaining("expected_version=3"));
}, 15000);

test("adding a trip expense retains the selected day when returning to the program", async () => {
  const document = fixture(), dayId = document.days[1].id;
  history.replaceState(null, "", `/admin/trips/builder?section=budget&day=${dayId}`);
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const user = userEvent.setup(); render(<TripProvider><TripEditor id="builder" /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "SIM-карта" }));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Отмена" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await user.click(screen.getByRole("button", { name: "День" }));
  expect(screen.getByRole("region", { name: "Программа дня" })).toBeVisible();
  expect(new URL(location.href).searchParams.get("day")).toBe(dayId);
});

test("lodging stays map-free, and day transport keeps local subtypes", async () => {
  const document = fixture(); history.replaceState(null, "", "/admin/trips/builder?section=day");
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const user = userEvent.setup(); render(<TripProvider><TripEditor id="builder" /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "\u041f\u0440\u043e\u0436\u0438\u0432\u0430\u043d\u0438\u0435" }));
  const lodging = within(screen.getByRole("dialog"));
  const route = lodging.getByText("Маршрут", { selector: "strong" }).closest("[data-editor-section]")!;
  await user.click(within(route as HTMLElement).getByText("Добавить ссылку", { selector: "summary" }));
  await user.click(lodging.getByRole("button", { name: "Добавить: Карта" }));
  expect(lodging.getByLabelText("Карта")).toBeVisible();
  expect(screen.queryByRole("region", { name: "Маршрут дня" })).not.toBeInTheDocument();
  expect(lodging.getByLabelText("Название события").closest("form")?.querySelector("canvas")).toBeNull();
  await user.click(lodging.getByRole("button", { name: "Отмена" }));
  await waitFor(() => expect(lodging.queryByLabelText("Название события")).not.toBeInTheDocument());
  await user.click(within(screen.getByLabelText("Добавить в маршрут")).getByRole("button", { name: "Транспорт" }));
  const panel = within(screen.getByRole("dialog"));
  await user.click(panel.getByRole("button", { name: "Изменить категорию" }));
  await user.click(panel.getByRole("combobox", { name: "Подкатегория" }));
  expect(screen.getByRole("option", { name: "Такси" })).toBeInTheDocument();
  expect(screen.getByRole("option", { name: "Пеший переход" })).toBeInTheDocument();
});

test.each([
  ["flight", "\u041f\u0435\u0440\u0435\u043b\u0451\u0442"],
  ["hotel", "\u041f\u0440\u043e\u0436\u0438\u0432\u0430\u043d\u0438\u0435"],
])("adding a %s opens its event form", async (_type, label) => {
  const document = fixture();
  history.replaceState(null, "", `/admin/trips/builder?section=day&day=${document.days[0].id}`);
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const user = userEvent.setup();
  render(<TripProvider><TripEditor id="builder" /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: label }));
  expect(within(screen.getByRole("dialog")).getByLabelText("\u041d\u0430\u0437\u0432\u0430\u043d\u0438\u0435 \u0441\u043e\u0431\u044b\u0442\u0438\u044f")).toBeVisible();
});

test("confirming deletion of a saved inline hotel removes it from the trip", async () => {
  const initial = fixture();
  const hotel = { ...newItem("hotel", initial.days[0], initial.base_currency, initial.start_date), title: "Отель" };
  const document = { ...initial, items: [...initial.items, hotel] } as TripDocument;
  document.calculation = calculateTrip(document);
  history.replaceState(null, "", "/admin/trips/builder?section=day");
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const save = vi.spyOn(tripApi, "save").mockResolvedValue(document);
  const user = userEvent.setup();
  render(<TripProvider userId="test-user"><TripEditor id="builder" /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: /Отель/ }));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Удалить элемент" }));
  const confirm = screen.getByRole("dialog", { name: "Удалить элемент?" });
  await user.click(within(confirm).getByRole("button", { name: "Удалить элемент" }));
  await waitFor(() => expect(save).toHaveBeenCalled(), { timeout: 5000 });
  expect(save.mock.calls.at(-1)![1].items).toEqual([expect.objectContaining(initial.items[0])]);
});

test("saving flights keeps each item in the rows and shared calendar for the next addition", async () => {
  const document = fixture(); history.replaceState(null, "", "/admin/trips/builder?section=day");
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const user = userEvent.setup(); render(<TripProvider><TripEditor id="builder" /></TripProvider>);
  const program = await screen.findByRole("region", { name: "\u041f\u0440\u043e\u0433\u0440\u0430\u043c\u043c\u0430 \u0434\u043d\u044f" });
  for (const title of ["Первый перелёт", "Второй перелёт"]) {
    await user.click(screen.getByRole("button", { name: "\u041f\u0435\u0440\u0435\u043b\u0451\u0442" }));
    const flights = within(screen.getByRole("dialog"));
    const form = flights.getByLabelText("Название события").closest("form")!;
    await user.clear(within(form).getByLabelText("Название события"));
    await user.type(within(form).getByLabelText("Название события"), title);
    await user.click(within(form).getByRole("tab", { name: "Расписание" }));
    const schedule = within(form.querySelector('[data-editor-section="schedule"]') as HTMLElement);
    await user.type(within(schedule.getByRole("group", { name: "Вылет" })).getByLabelText("Местное время"), "09:00");
    await user.type(within(schedule.getByRole("group", { name: "Прилёт" })).getByLabelText("Местное время"), "11:00");
    await user.click(within(form).getByRole("tab", { name: "Стоимость" }));
    await user.clear(within(form).getByLabelText("Цена билета"));
    await user.type(within(form).getByLabelText("Цена билета"), "500");
    await user.click(within(form).getByRole("button", { name: "Сохранить" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(program).toHaveTextContent(title);
  }
}, 15000);

test("cancelling a new flight keeps saved rows and discards only the unsaved form", async () => {
  const initial = fixture();
  const savedFlight = { ...newItem("flight", initial.days[0], initial.base_currency, initial.start_date), title: "Сохранённый рейс", start_time: "09:00", end_time: "11:00" };
  const document = { ...initial, items: [...initial.items, savedFlight] } as TripDocument;
  document.calculation = calculateTrip(document);
  history.replaceState(null, "", "/admin/trips/builder?section=day");
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  vi.spyOn(tripApi, "save").mockResolvedValue(document);
  const user = userEvent.setup(); render(<TripProvider><TripEditor id="builder" /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "\u041f\u0435\u0440\u0435\u043b\u0451\u0442" }));
  const flights = within(screen.getByRole("dialog"));
  const form = flights.getByLabelText("Название события").closest("form")!;
  await user.clear(within(form).getByLabelText("Название события"));
  await user.type(within(form).getByLabelText("Название события"), "Черновик перелёта");
  await user.click(within(form).getByRole("button", { name: "Отмена" }));
  const discard = await screen.findByRole("dialog", { name: "Закрыть без сохранения?" });
  await user.click(within(discard).getByRole("button", { name: "Не сохранять" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  const program = screen.getByRole("region", { name: "\u041f\u0440\u043e\u0433\u0440\u0430\u043c\u043c\u0430 \u0434\u043d\u044f" });
  expect(program).toHaveTextContent("\u0421\u043e\u0445\u0440\u0430\u043d\u0451\u043d\u043d\u044b\u0439 \u0440\u0435\u0439\u0441");
  expect(program).not.toHaveTextContent("\u0427\u0435\u0440\u043d\u043e\u0432\u0438\u043a \u043f\u0435\u0440\u0435\u043b\u0451\u0442\u0430");
});

test("flight forms receive unique places from saved flights", async () => {
  const initial = fixture();
  const savedFlight = { ...newItem("flight", initial.days[0], initial.base_currency, initial.start_date), title: "Рейс в Токио", departure_country_code: "JP", departure_city: "Токио", arrival_country_code: "JP", arrival_city: "Токио" };
  const document = { ...initial, items: [...initial.items, savedFlight] } as TripDocument;
  document.calculation = calculateTrip(document);
  history.replaceState(null, "", "/admin/trips/builder?section=day");
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const user = userEvent.setup(); render(<TripProvider><TripEditor id="builder" /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "\u041f\u0435\u0440\u0435\u043b\u0451\u0442" }));
  const flights = within(screen.getByRole("dialog"));
  const form = flights.getByLabelText("Название события").closest("form")!;
  await user.click(within(form).getByText("Страна и город вылета"));
  await user.click(within(form).getByRole("combobox", { name: "Вылет — город" }));
  expect(screen.getAllByRole("option", { name: /Токио/ })).toHaveLength(1);
});

test("adding another flight does not replace an open form", async () => {
  const document = fixture(); history.replaceState(null, "", "/admin/trips/builder?section=day");
  vi.spyOn(tripApi, "get").mockResolvedValue(document);
  const user = userEvent.setup(); render(<TripProvider><TripEditor id="builder" /></TripProvider>);
  const add = await screen.findByRole("button", { name: "\u041f\u0435\u0440\u0435\u043b\u0451\u0442" });
  await user.click(add);
  const flights = within(screen.getByRole("dialog"));
  const firstTitle = flights.getByLabelText("Название события");
  await user.clear(firstTitle); await user.type(firstTitle, "Черновик первого рейса");
  fireEvent.click(add);
  expect(flights.getAllByLabelText("Название события")).toHaveLength(1);
  expect(flights.getByLabelText("Название события")).toHaveValue("Черновик первого рейса");
  expect(screen.getByText("Сначала сохраните или отмените открытую форму.")).toBeVisible();
});
