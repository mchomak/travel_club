import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import Page from "./page";

test("renders published client fields in both modes without a print action", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Путешествие", client_note: "Вступление", client_background: "cream", client_intro_color: "forest",
    start_date: "2028-03-01", end_date: "2028-03-01", participants: 1,
    days: [{ date: "2028-03-01", title: "", city: "Город", client_note: "Описание дня", items: [
      { type: "activity", title: "Событие клиента", description: "Описание клиента", client_meeting_instructions: "У входа", client_icon: "camera", client_icon_color: "clay", client_text_color: "forest" },
    ] }], general_items: [],
  })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  expect(view.getByText("Вступление")).toHaveStyle({ color: "#244e41" });
  expect(view.getByText("Описание дня")).toBeVisible();
  expect(view.queryByRole("heading", { name: "Город" })).not.toBeInTheDocument();
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  expect(view.getByText("Описание клиента")).toHaveStyle({ color: "#244e41" });
  expect(view.getByText("У входа")).toBeVisible();
  expect(container.querySelector(".lucide-camera")).not.toBeNull();
  expect(view.queryByRole("button", { name: /распечатать|pdf/i })).not.toBeInTheDocument();
});

test("selecting a listed place centers it and reset restores the map", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Маршрут", start_date: "2028-03-01", end_date: "2028-03-01", participants: 2,
    days: [{ date: "2028-03-01", items: [
      { type: "activity", title: "Музей", map_place: { name: "Музей", latitude: 13.7, longitude: 100.5 } },
      { type: "activity", title: "Парк", map_place: { name: "Парк", latitude: 13.8, longitude: 100.6 } },
    ] }], general_items: [],
  })));
  const view = within(render(await Page({ params })).container);
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  const marker = await view.findByRole("button", { name: "Выбрать место: Музей" });
  const original = marker.getAttribute("transform");
  fireEvent.click(view.getByRole("button", { name: "1: Музей" }));
  await waitFor(() => expect(marker.getAttribute("transform")).toMatch(/^translate\(300 160\)$/));
  fireEvent.click(view.getByRole("button", { name: "Вернуть исходный вид карты" }));
  expect(marker.getAttribute("transform")).toBe(original);
  fireEvent.click(view.getByRole("button", { name: "1: Музей" }));
  await waitFor(() => expect(marker.getAttribute("transform")).toMatch(/^translate\(300 160\)$/));
  fireEvent.click(view.getByRole("button", { name: "Вернуть исходный вид карты" }));
  fireEvent.click(view.getByRole("button", { name: "Приблизить карту" }));
  const manualView = marker.getAttribute("transform");
  fireEvent.click(view.getByRole("button", { name: "1: Музей" }));
  await waitFor(() => expect(marker.getAttribute("transform")).toMatch(/^translate\(300 160\)$/));
  fireEvent.click(view.getByRole("button", { name: "Вернуть исходный вид карты" }));
  expect(marker.getAttribute("transform")).toBe(manualView);
});

test("keeps transfers compact except trains and ferries and links each endpoint", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Маршрут", start_date: "2028-03-01", end_date: "2028-03-01", participants: 2,
    days: [{ date: "2028-03-01", city: "Бангкок", items: [
      { type: "activity", title: "Ресторан", map_place: { name: "Ресторан", latitude: 13.7, longitude: 100.5 } },
      { type: "transfer", subtype: "taxi", title: "Групповой трансфер аэропорт → отель", start_time: "10:00", end_time: "10:30", description: "Детали поездки", map_place: { name: "Отправление", latitude: 13.7, longitude: 100.5 }, map_end_place: { name: "Прибытие", latitude: 13.8, longitude: 100.6 } },
      { type: "transfer", subtype: "water", title: "Катер", description: "Детали катера", map_place: { name: "Причал катера", latitude: 13.6, longitude: 100.4 } },
      { type: "transfer", subtype: "ferry", title: "Паром", description: "Детали парома", map_place: { name: "Причал парома", latitude: 13.9, longitude: 100.7 } },
      { type: "transfer", subtype: "train", title: "Поезд", description: "Детали поезда" },
    ] }], general_items: [],
  })));
  const view = within(render(await Page({ params })).container);
  expect(view.getByRole("img", { name: "Обзорная карта поездки" })).toBeVisible();
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  const restaurant = view.getByRole("button", { name: "Выбрать событие: Ресторан" });
  fireEvent.click(restaurant.closest("li")!);
  expect(restaurant).toHaveAttribute("aria-pressed", "true");
  expect(view.queryByRole("button", { name: "Выбрать место: Отправление" })).not.toBeInTheDocument();
  expect(view.getByText("Детали поездки")).not.toBeVisible();
  expect(view.getByText("Групповой трансфер")).toBeVisible();
  fireEvent.click(view.getByRole("button", { name: /Групповой трансфер/ }));
  expect(view.getByText("Детали поездки")).toBeVisible();
  expect(view.getByText("Детали катера")).not.toBeVisible();
  expect(within(view.getByRole("link", { name: "Открыть Причал парома в Google Maps" }).closest("ol")!).queryByText("Причал катера")).not.toBeInTheDocument();
  expect(view.getByRole("link", { name: "Открыть Причал парома в Google Maps" })).toBeVisible();
  expect(view.getByText("Детали парома")).toBeVisible();
  expect(view.getByText("Детали поезда")).toBeVisible();
  const card = within(view.getByText("Детали поездки").closest("li")!);
  fireEvent.click(card.getByRole("button", { name: "Открыть точки в Google Maps" }));
  expect(card.getByRole("link", { name: "Отправление" })).toHaveAttribute("href", "https://www.google.com/maps/search/?api=1&query=13.7%2C100.5");
  expect(card.getByRole("link", { name: "Прибытие" })).toHaveAttribute("href", "https://www.google.com/maps/search/?api=1&query=13.8%2C100.6");
});

const token = "a".repeat(43);
const params = Promise.resolve({ token });
afterEach(() => vi.unstubAllGlobals());

test("shows an inclusive duration, guide navigation and an honest empty day", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Зимняя поездка", start_date: "2028-02-28", end_date: "2028-03-01",
    participants: 1, client_note: "", internal_title: "Рабочий черновик",
    days: [{ date: "2028-02-28", city: "Осака", title: "", items: [], client_note: "" }],
    general_items: [],
  })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  expect(view.getByText("3 дня")).toBeVisible();
  expect(view.getByText("1 участник")).toBeVisible();
  expect(view.getByRole("button", { name: "Обзор поездки" })).toHaveAttribute("aria-current", "page");
  expect(view.getByRole("button", { name: /Практический план/ })).toBeEnabled();
  expect(view.getByRole("heading", { name: "О путешествии" })).toBeVisible();
  expect(view.getByRole("heading", { name: "Программа по дням" })).toBeVisible();
  expect(view.queryByText("Описание этого дня пока не добавлено.")).not.toBeInTheDocument();
  expect(container).not.toHaveTextContent(/Свободное время|Рабочий черновик/);
  expect(container.querySelector('img[src*="/photos/"]')).toBeNull();
});

test("normalizes locale-specific spaces in the date range for hydration", async () => {
  const formatter = vi.spyOn(Intl.DateTimeFormat.prototype, "formatRange").mockReturnValue("20–21 ноября 2026\u202fг.");
  try {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
      client_title: "Маршрут", start_date: "2026-11-20", end_date: "2026-11-21", participants: 1, days: [], general_items: [],
    })));
    const { container } = render(await Page({ params }));
    expect(within(container).getByText("20–21 ноября 2026 г.").textContent).toBe("20–21 ноября 2026 г.");
  } finally { formatter.mockRestore(); }
});

test("uses assigned catalogue photos and keeps day events in the practical plan", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Путешествие по Китаю", cover_photo_id: "shanghai-night",
    start_date: "2026-11-20", end_date: "2026-11-21", participants: 2, client_note: "",
    days: [
      { date: "2026-11-20", title: "Вдоль канала", city: "Сучжоу", photo_id: "suzhou-canal",
        client_note: "Day description", items: Array.from({ length: 5 }, (_, i) => ({ type: "excursion", title: `Прогулка ${i + 1}` })) },
      { date: "2026-11-21", title: "В Шанхае", city: "Шанхай", photo_id: "https://untrusted.example/photo", items: [] },
    ],
    general_items: [{ title: "Общее событие", type: "activity" }],
  })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  expect(view.getByRole("img", { name: "Ночная панорама Шанхая с реки" })).toBeVisible();
  expect(view.getByRole("img", { name: "Лодки и дома у канала" })).toBeVisible();
  expect(view.getAllByRole("img")).toHaveLength(2);
  expect(container.innerHTML).not.toContain("untrusted.example");
  const day = within(view.getByRole("region", { name: "День 1" }));
  expect(day.getByText("Day description")).toBeVisible();
  expect(day.queryByText("Сучжоу")).not.toBeInTheDocument();
  expect(day.getByText("День 01").parentElement).toContainElement(day.getByText("20 ноября 2026 г."));
  expect(day.queryByText("Jumbo Jin / Pexels", { selector: "figcaption" })).not.toBeInTheDocument();
  expect(day.queryByRole("heading", { name: /3$/ })).not.toBeInTheDocument();
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  expect(view.getByRole("heading", { name: /5$/ })).toBeVisible();
  expect(view.getByRole("heading", { name: "Общее событие" })).toBeVisible();
});

test("provides a short cover excerpt and the complete long note in the overview", async () => {
  const note = "В первый день мы пройдём пешком от набережной до сада. ".repeat(6).trim();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Весенний маршрут", start_date: "2027-04-10", end_date: "2027-04-10",
    participants: 1, client_note: note, days: [], general_items: [],
  })));
  const { container } = render(await Page({ params }));
  expect(within(container).getByText(note)).toBeVisible();
  expect(within(container).getByText(/^В первый день.*…$/).textContent!.length).toBeLessThanOrEqual(240);
});

test("reads the public itinerary anonymously and renders client fields, dated travel and hotel stays", async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({
    client_title: "Поездка в Японию", start_date: "2026-11-20", end_date: "2026-11-23",
    participants: 2, client_note: "Возьмите паспорт", internal_note: "Секретный комментарий",
    days: [{ date: "2026-11-20", city: "Токио", title: "Вылет", client_note: "Встречаемся у выхода",
      items: [{ title: "Ночной рейс", description: "Прямой рейс", start_time: "23:20:00", end_time: "06:30:00",
        end_date: "2026-11-21", departure_utc_offset_minutes: 180, arrival_utc_offset_minutes: 540,
        type: "flight", departure_city: "Москва", arrival_city: "Осака",
        client_note: "Ручная кладь", external_url: null },
        { type: "transfer", title: "Трансфер", departure_label: "Терминал 2", arrival_label: "Отель у реки" }] }],
    general_items: [{ type: "hotel", title: "Гостиница", check_in: "2026-11-21", check_out: "2026-11-23", check_in_time: "14:00:00", check_out_time: "11:00:00" }],
  }));
  vi.stubGlobal("fetch", fetcher);
  const { container } = render(await Page({ params }));
  const view = within(container);
  const [url, options] = fetcher.mock.calls[0];
  expect(new URL(url).pathname).toBe(`/api/public/trips/${token}`);
  expect(options).toMatchObject({ cache: "no-store", credentials: "omit", redirect: "error" });
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  for (const name of ["Поездка в Японию", "Ночной рейс", "Гостиница"]) expect(view.getByRole("heading", { name })).toBeVisible();
  for (const note of ["Возьмите паспорт", "Встречаемся у выхода", "Ручная кладь"]) expect(view.getByText(note)).toBeVisible();
  expect(container).toHaveTextContent(/23:20 UTC\+3.*21 ноября.*06:30 UTC\+9/);
  expect(container).toHaveTextContent(/Заезд.*21 ноября.*14:00.*Выезд.*23 ноября.*11:00/);
  expect(container).toHaveTextContent(/Москва.*Осака/);
  expect(container).not.toHaveTextContent("Терминал 2 → Отель у реки");
  expect(container).not.toHaveTextContent("Секретный комментарий");
  expect(container.innerHTML).not.toContain("private.example");
});

test("uses flight cities and hides unstructured locations even when cities are missing", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Перелёты", start_date: "2026-11-20", end_date: "2026-11-20",
    participants: 2, days: [], general_items: [
      { type: "flight", title: "Перелёт с городами", departure_city: "Москва", arrival_city: "Осака",
        location: "Санкт-Петербург — Токио", departure_label: "Прежний вокзал", arrival_label: "Прежняя станция" },
      { type: "flight", title: "Перелёт с одним городом", arrival_city: "Ханой", location: "Адлер — Пекин" },
      { type: "flight", title: "Перелёт без городов", location: "Место прошлой встречи" },
    ],
  })));
  const { container } = render(await Page({ params }));
  const [current, partial, withoutCities] = within(container).getAllByRole("listitem").map(item => within(item));
  expect(current.getByText("Москва → Осака")).toBeVisible();
  for (const text of ["Санкт-Петербург — Токио", "Прежний вокзал", "Прежняя станция"]) {
    expect(current.queryByText(text, { exact: false })).not.toBeInTheDocument();
  }
  expect(partial.getByText("Прибытие: Ханой")).toBeVisible();
  expect(partial.queryByText("Адлер — Пекин")).not.toBeInTheDocument();
  expect(withoutCities.getByRole("heading", { name: "Перелёт без городов" })).toBeVisible();
  expect(withoutCities.queryByText("Место прошлой встречи")).not.toBeInTheDocument();
});

test("shows destinations that belong to the current event type after a type change", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Наземная программа", start_date: "2026-11-20", end_date: "2026-11-21",
    participants: 2, days: [], general_items: [
      { type: "hotel", title: "Отель", location: "Набережная, 1", check_in: "2026-11-20", check_out: "2026-11-21",
        departure_city: "Старый город отправления", arrival_city: "Старый город прибытия",
        departure_label: "Старый терминал", arrival_label: "Старый вокзал" },
      ...["transfer", "train_bus", "rental"].map(type => ({
        type, title: `Поездка на транспорте (${type})`, location: "Через центр", departure_label: "Речной вокзал",
        arrival_label: "Музей", departure_city: "Старый город отправления", arrival_city: "Старый город прибытия",
      })),
    ],
  })));
  const { container } = render(await Page({ params }));
  const [hotel, ...transport] = within(container).getAllByRole("listitem").map(item => within(item));
  expect(hotel.getByText("Набережная, 1")).toBeVisible();
  expect(hotel.getByText(/Заезд.*Выезд/)).toBeVisible();
  expect(hotel.queryByText(/Старый/)).not.toBeInTheDocument();
  for (const item of transport) {
    expect(item.getByText("Речной вокзал → Музей")).toBeVisible();
    expect(item.getByText("Через центр")).toBeVisible();
    expect(item.queryByText(/Старый/)).not.toBeInTheDocument();
  }
});

test("an invalid or revoked link produces the same not-found outcome without rendering server detail", async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response("private backend detail", { status: 404 }));
  vi.stubGlobal("fetch", fetcher);
  await expect(Page({ params: Promise.resolve({ token: ".." }) })).rejects.toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
  expect(fetcher).not.toHaveBeenCalled();
  await expect(Page({ params })).rejects.toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
  expect(fetcher).toHaveBeenCalledOnce();
});


test("practical plan shows ordered events and lets travelers switch regions or see the whole day", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Маршрут", start_date: "2026-11-20", end_date: "2026-11-20", participants: 2, client_note: "",
    days: [{ date: "2026-11-20", title: "День в пути", city: "Токио", items: [
      { type: "flight", title: "Рейс", start_time: "10:00:00", departure_city: "Токио", arrival_city: "Осака",
        map_place: { name: "Аэропорт отправления", latitude: 35.55, longitude: 139.78 },
        map_end_place: { name: "Аэропорт прибытия", latitude: 34.43, longitude: 135.24 }, external_url: "https://example.com/ticket" },
      { type: "meal", title: "Обед", description: "Без точки", stages: [{ id: "stage-1", title: "First stage", start_time: "12:00:00", end_time: "13:00:00", notes: "Stage note" }] }
    ] }], general_items: []
  })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  expect(view.queryByRole("heading", { name: "Программа по дням" })).not.toBeInTheDocument();
  expect(view.getByRole("heading", { name: "Рейс" })).toBeVisible();
  expect(view.getByRole("heading", { name: "Обед" })).toBeVisible();
  const program = view.getByText("Программа события · 1 этап").closest("details")!;
  expect(program).not.toHaveAttribute("open");
  expect(view.getByText("First stage")).not.toBeVisible();
  fireEvent.click(within(program).getByText("Программа события · 1 этап"));
  expect(view.getByText("First stage")).toBeVisible();
  expect(view.getByText("12:00 — 13:00")).toBeVisible();
  expect(view.getByText("Stage note")).not.toBeVisible();
  fireEvent.click(view.getByText("First stage"));
  expect(view.getByText("Stage note")).toBeVisible();
  expect(view.getByRole("link", { name: /Открыть ресурс/ })).toHaveAttribute("href", "https://example.com/ticket");
  fireEvent.click(view.getByText(/Карта дня/));
  expect(view.getByText(/Прямые линии/)).toBeVisible();
  fireEvent.click(view.getByRole("button", { name: "2: Рейс" }));
  expect(view.getByRole("button", { name: "Осака" })).toHaveAttribute("aria-pressed", "true");
  expect(await view.findByRole("button", { name: "Выбрать место: Аэропорт прибытия" })).toBeVisible();
  expect(view.queryByRole("button", { name: "Выбрать место: Аэропорт отправления" })).not.toBeInTheDocument();
  fireEvent.click(view.getByRole("button", { name: "Весь день" }));
  expect(view.getByRole("button", { name: "Выбрать место: Аэропорт отправления" })).toBeVisible();
});

test("places an overnight arrival on the next day and links to its coordinates", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Маршрут", start_date: "2026-11-20", end_date: "2026-11-21", participants: 1,
    days: [
      { date: "2026-11-20", items: [{ type: "flight", title: "Ночной рейс", start_time: "23:00", end_time: "06:00", end_date: "2026-11-21", departure_utc_offset_minutes: 180, arrival_utc_offset_minutes: 180, map_place: { name: "Вылет", latitude: 35, longitude: 139 }, map_end_place: { name: "Прилёт", latitude: 34, longitude: 135 } }] },
      { date: "2026-11-21", items: [{ type: "meal", title: "Завтрак", external_url: "javascript:alert(1)" }] },
    ], general_items: [],
  })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  const first = within(view.getByRole("region", { name: "Практический план: день 1" }));
  const second = within(view.getByRole("region", { name: "Практический план: день 2" }));
  expect(first.queryByRole("link", { name: /Открыть Прилёт/ })).not.toBeInTheDocument();
  expect(second.getByRole("link", { name: /Открыть Прилёт/ })).toBeVisible();
  expect(second.getByRole("heading", { name: "Завтрак" })).toBeVisible();
  expect(second.getByRole("heading", { name: "Прибытие: Ночной рейс" })).toBeVisible();
  expect(second.getByText("06:00")).toBeVisible();
  expect(second.queryByRole("link", { name: /Открыть ресурс/ })).not.toBeInTheDocument();
  expect(second.getByRole("link", { name: /Открыть Прилёт/ })).toHaveAttribute("href", "https://www.google.com/maps/search/?api=1&query=34%2C135");
  fireEvent.click(second.getByRole("button", { name: "1: Ночной рейс" }));
  expect(second.getByRole("button", { name: "Прибытие: Ночной рейс" })).toHaveAttribute("aria-pressed", "true");
});

test("places an undated hotel on its stay dates and retains other general items", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Поездка", start_date: "2026-11-20", end_date: "2026-11-21", participants: 1,
    days: [{ date: "2026-11-20", items: [] }, { date: "2026-11-21", items: [] }],
    general_items: [{ type: "hotel", title: "Отель", check_in: "2026-11-20", check_out: "2026-11-21", map_place: { name: "Отель у моря", latitude: 40, longitude: 30 } }, { type: "other", title: "Страховка" }],
  })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  for (const day of [1, 2]) {
    const region = within(view.getByRole("region", { name: `Практический план: день ${day}` }));
    expect(region.getByRole("heading", { name: "Отель" })).toBeVisible();
    expect(region.getByRole("link", { name: /Открыть Отель у моря/ })).toBeVisible();
  }
  expect(view.getByRole("heading", { name: "Страховка" })).toBeVisible();
});

test("keeps departure before arrival even when local arrival time is earlier", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Маршрут", start_date: "2026-11-20", end_date: "2026-11-20", participants: 1,
    days: [{ date: "2026-11-20", items: [{ type: "flight", title: "Рейс", start_time: "14:00", end_time: "09:00", end_date: "2026-11-20", map_place: { name: "Отправление", latitude: 35, longitude: 139 }, map_end_place: { name: "Прибытие", latitude: 40, longitude: -73 } }] }], general_items: [],
  })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  const departure = view.getByRole("link", { name: /Открыть Отправление/ }).closest("li")!;
  const arrival = view.getByRole("link", { name: /Открыть Прибытие/ }).closest("li")!;
  expect(departure).toHaveTextContent(/^1Отправление/);
  expect(arrival).toHaveTextContent(/^2Прибытие/);
});

test("offers place links for general events without inventing a day", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Маршрут", start_date: "2026-11-20", end_date: "2026-11-20", participants: 1,
    days: [{ date: "2026-11-20", items: [] }],
    general_items: [{ type: "activity", title: "Встреча", map_place: { name: "Площадь", latitude: 45, longitude: 30 }, map_end_place: { name: "Музей", latitude: 46, longitude: 31 } }],
  })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  fireEvent.click(view.getByRole("button", { name: "Открыть точки в Google Maps" }));
  expect(view.getByRole("link", { name: "Отправление" })).toHaveAttribute("href", "https://www.google.com/maps/search/?api=1&query=45%2C30");
  expect(view.getByRole("link", { name: "Прибытие" })).toHaveAttribute("href", "https://www.google.com/maps/search/?api=1&query=46%2C31");
  expect(within(view.getByRole("region", { name: "Практический план: день 1" })).queryByText("Встреча")).not.toBeInTheDocument();
});

test("groups repeat visits without merging a differently named entrance", async () => {
  const hotel = { name: "Отель", latitude: 45, longitude: 30 };
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    start_date: "2026-11-20", end_date: "2026-11-20", participants: 2,
    days: [{ date: "2026-11-20", items: [
      { type: "activity", title: "Заезд", map_place: hotel },
      { type: "activity", title: "Встреча у входа", map_place: { ...hotel, name: "Вход" } },
      { type: "activity", title: "Возвращение", map_place: hotel },
    ] }], general_items: [],
  })));
  const result = within(render(await Page({ params })).container);
  fireEvent.click(result.getByRole("button", { name: "Практический план" }));
  expect(result.getAllByRole("link", { name: "Открыть Отель в Google Maps" })).toHaveLength(1);
  fireEvent.click(result.getByRole("button", { name: "3: Возвращение" }));
  expect(result.getByRole("button", { name: "Выбрать событие: Возвращение" })).toHaveAttribute("aria-pressed", "true");
  expect(result.getByRole("link", { name: "Открыть Вход в Google Maps" })).toBeVisible();
});

test("dragging and releasing the day map keeps the itinerary usable", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Маршрут", start_date: "2026-11-20", end_date: "2026-11-20", participants: 1,
    days: [{ date: "2026-11-20", items: [{ type: "activity", title: "Парк", map_place: { name: "Парк", latitude: 45, longitude: 30 } }] }],
    general_items: [],
  })));
  const view = within(render(await Page({ params })).container);
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  const map = await view.findByRole("img", { name: "Карта мест дня" });
  Object.defineProperty(map, "setPointerCapture", { value: vi.fn() });
  vi.spyOn(map, "getBoundingClientRect").mockReturnValue({ width: 600 } as DOMRect);
  act(() => {
    fireEvent.pointerDown(map, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(map, { clientX: 120, clientY: 120, pointerId: 1 });
    fireEvent.pointerUp(map, { clientX: 120, clientY: 120, pointerId: 1 });
  });
  expect(view.getByRole("heading", { name: "Парк" })).toBeVisible();
});

test("map tiles send only origin and report an unavailable basemap", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Маршрут", start_date: "2026-11-20", end_date: "2026-11-20", participants: 1,
    days: [{ date: "2026-11-20", items: [{ type: "activity", title: "Место", map_place: { name: "Парк", latitude: 45, longitude: 30 } }] }], general_items: [],
  })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  await waitFor(() => expect(container.querySelector('img[src^="https://tile.openstreetmap.org/"]')).not.toBeNull());
  const tile = container.querySelector('img[src^="https://tile.openstreetmap.org/"]')!;
  expect(tile).toHaveAttribute("referrerpolicy", "origin");
  fireEvent.error(tile);
  expect(view.getByText(/Подложка карты недоступна/)).toBeVisible();
  expect(view.getByRole("link", { name: /Открыть Парк/ })).toHaveAttribute("rel", "noopener noreferrer");
});

test("connects map selection to events and groups unique public resources", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Маршрут", start_date: "2026-11-20", end_date: "2026-11-20", participants: 1,
    days: [{ date: "2026-11-20", items: [
      { type: "activity", title: "Музей", stages: [{ id: "stage", title: "Экспозиция", notes: "Вход справа" }], map_place: { name: "Музей", latitude: 45, longitude: 30 }, movement: { mode: "walk", duration_seconds: 3900 }, external_url: "https://example.com/tickets" },
      { type: "activity", title: "Галерея", external_url: "https://example.com/tickets" },
      { type: "hotel", title: "Отель", external_url: "javascript:alert(1)" },
    ] }], general_items: [],
  })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  await waitFor(() => expect(view.getByRole("button", { name: "Выбрать место: Музей" })).toBeInTheDocument());
  const marker = view.getByRole("button", { name: "Выбрать место: Музей" });
  const program = view.getByText("Программа события · 1 этап").closest("details")!;
  fireEvent.click(within(program).getByText("Программа события · 1 этап"));
  fireEvent.click(view.getByRole("button", { name: "Выбрать место: Музей" }));
  expect(program).toHaveAttribute("open");
  expect(view.getByText("Экспозиция")).toBeVisible();
  expect(view.getByRole("button", { name: "Выбрать место: Музей" })).toBe(marker);
  expect(view.getByRole("button", { name: "Выбрать событие: Музей" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(view.getByRole("button", { name: "Выбрать событие: Галерея" }));
  expect(view.getByRole("button", { name: "Выбрать место: Музей" })).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(view.getByRole("button", { name: "Выбрать событие: Музей" }));
  expect(view.getByRole("button", { name: "Выбрать место: Музей" })).toHaveAttribute("aria-pressed", "true");
  expect(view.getByLabelText("Пешком · 1 ч 5 мин")).toBeVisible();
  const resources = within(view.getByRole("region", { name: "Полезные ссылки" }));
  fireEvent.click(resources.getByText("Экскурсии и впечатления"));
  expect(resources.getAllByRole("link")).toHaveLength(1);
  expect(resources.queryByText("Ресурс события")).not.toBeInTheDocument();
  expect(resources.getByRole("link").closest("li")!.querySelector("p")).toBeNull();
  expect(resources.queryByText("Проживание")).not.toBeInTheDocument();
});


test("shows flight UTC offsets only when both are known and differ", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Flights", start_date: "2026-11-20", end_date: "2026-11-20", participants: 1, days: [],
    general_items: [
      { type: "flight", title: "Same zone", start_time: "10:00", end_time: "12:00", departure_utc_offset_minutes: 180, arrival_utc_offset_minutes: 180 },
      { type: "flight", title: "Different zones", start_time: "10:00", end_time: "12:00", departure_utc_offset_minutes: 180, arrival_utc_offset_minutes: 540 },
      { type: "flight", title: "Partial zone", start_time: "10:00", end_time: "12:00", departure_utc_offset_minutes: 180, arrival_utc_offset_minutes: null },
    ],
  })));
  const { container } = render(await Page({ params }));
  const [same, different, partial] = within(container).getAllByRole("listitem");
  expect(same).toHaveTextContent("10:00 — 12:00");
  expect(same).not.toHaveTextContent("UTC");
  expect(different).toHaveTextContent("10:00 UTC+03:00 — 12:00 UTC+09:00");
  expect(partial).toHaveTextContent("10:00 — 12:00");
  expect(partial).not.toHaveTextContent("UTC");
});


test("renders uploaded day photos through the token-scoped endpoint", async () => {
  const photoId = `upload-${"a".repeat(32)}`;
  const revision = "11111111-1111-4111-8111-111111111111";
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Trip", start_date: "2026-11-20", end_date: "2026-11-20", participants: 1, media_revision: revision,
    days: [{ date: "2026-11-20", title: "Day", photo_id: photoId, items: [] }], general_items: [],
  })));
  const { container } = render(await Page({ params }));
  expect(container.querySelector("img")).toHaveAttribute("src", `/api/public/trips/${token}/photos/${photoId}?revision=${revision}`);
});


test("shows published map, information and booking links in the practical event", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Trip", start_date: "2026-11-20", end_date: "2026-11-20", participants: 1,
    days: [{ date: "2026-11-20", items: [{ type: "activity", title: "Visit", map_url: "https://example.com/map", external_url: "https://example.com/info", booking_url: "https://example.com/booking" }] }], general_items: [],
  })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  const event = within(view.getByRole("heading", { name: "Visit" }).closest("li")!);
  expect(event.getByRole("link", { name: /Карта/ })).toHaveAttribute("href", "https://example.com/map");
  expect(event.getByRole("link", { name: /Открыть ресурс/ })).toHaveAttribute("href", "https://example.com/info");
  expect(event.getByRole("link", { name: /Бронирование/ })).toHaveAttribute("href", "https://example.com/booking");
});

test("shows the geography in visit order without a nonworking map link", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Маршрут", start_date: "2026-11-20", end_date: "2026-11-23", participants: 1,
    client_note: "Вступление\n\nПолное описание путешествия.",
    days: ["Токио", "Токио", "Киото", "Токио"].map((city, index) => ({
      date: `2026-11-${20 + index}`, country: "Япония", city, items: [],
    })), general_items: [],
  })));
  const { container } = render(await Page({ params }));
  const about = within(within(container).getByRole("heading", { name: "О путешествии" }).closest("section")!);
  expect(about.getByRole("heading", { name: "География путешествия" })).toBeVisible();
  expect(about.getByText("Токио — Киото — Токио")).toBeVisible();
  expect(about.getByText("Япония")).toBeVisible();
  expect(about.getByText("Полное описание путешествия.")).toBeVisible();
  expect(about.queryByText("Вступление")).not.toBeInTheDocument();
  expect(about.queryByRole("link", { name: /карта/i })).not.toBeInTheDocument();
});

test("omits the geography column when no public geography exists", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Маршрут", start_date: "2026-11-20", end_date: "2026-11-20", participants: 1,
    client_note: "", days: [{ date: "2026-11-20", items: [] }], general_items: [],
  })));
  const { container } = render(await Page({ params }));
  const about = within(within(container).getByRole("heading", { name: "О путешествии" }).closest("section")!);
  expect(about.queryByRole("heading", { name: "География путешествия" })).not.toBeInTheDocument();
  expect(about.getByText("Описание путешествия пока не добавлено.")).toBeVisible();
});

test("does not repeat hero facts when a short note has no geography", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Trip", start_date: "2026-11-20", end_date: "2026-11-20", participants: 1,
    client_note: "Short introduction", days: [], general_items: [],
  })));
  const { container } = render(await Page({ params }));
  const about = within(within(container).getByRole("heading", { name: "\u041e \u043f\u0443\u0442\u0435\u0448\u0435\u0441\u0442\u0432\u0438\u0438" }).closest("section")!);
  expect(about.queryByText(/2026/)).not.toBeInTheDocument();
  expect(about.queryByText("Short introduction")).not.toBeInTheDocument();
  expect(about.queryByText(/\u043f\u043e\u043a\u0430 \u043d\u0435 \u0434\u043e\u0431\u0430\u0432\u043b\u0435\u043d\u043e/)).not.toBeInTheDocument();
});

test("preserves returning to a country when cities are absent", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Trip", start_date: "2026-11-20", end_date: "2026-11-23", participants: 1,
    days: ["Japan", "Japan", "Korea", "Japan"].map((country, index) => ({ date: `2026-11-${20 + index}`, country, items: [] })), general_items: [],
  })));
  const { container } = render(await Page({ params }));
  expect(within(container).getByText("Japan \u2014 Korea \u2014 Japan")).toBeVisible();
});

test("keeps a country-only day in a route with cities", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Trip", start_date: "2026-11-20", end_date: "2026-11-22", participants: 1,
    days: [{ date: "2026-11-20", country: "Japan", city: "Tokyo", items: [] },
      { date: "2026-11-21", country: "Korea", items: [] },
      { date: "2026-11-22", country: "Japan", city: "Tokyo", items: [] }], general_items: [],
  })));
  const { container } = render(await Page({ params }));
  expect(within(container).getByText("Tokyo \u2014 Korea \u2014 Tokyo")).toBeVisible();
});

test("shows day navigation only for long itineraries and opens the practical plan from the conclusion", async () => {
  const days = Array.from({ length: 7 }, (_, index) => ({ date: `2028-03-0${index + 1}`, title: `День ${index + 1}`, items: [] }));
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ client_title: "Маршрут", start_date: "2028-03-01", end_date: "2028-03-07", participants: 1, days, general_items: [] })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  const navigation = view.getByRole("navigation", { name: "Переход к дню" });
  expect(within(navigation).getAllByRole("link")).toHaveLength(7);
  expect(within(navigation).getByRole("link", { name: "День 7" })).toHaveAttribute("href", "#overview-day-2028-03-07");
  const measurements = days.map((day, index) => {
    const section = container.querySelector(`#overview-day-${day.date}`)!;
    return vi.spyOn(section, "getBoundingClientRect").mockReturnValue({ top: index === 0 ? -100 : index === 1 ? 10 : 500, bottom: 0 } as DOMRect);
  });
  vi.useFakeTimers();
  fireEvent.scroll(window);
  fireEvent.scroll(window);
  act(() => { vi.advanceTimersByTime(100); });
  vi.useRealTimers();
  expect(measurements[1]).toHaveBeenCalledTimes(1);
  expect(within(navigation).getByRole("link", { name: "День 2" })).toHaveAttribute("aria-current", "location");
  fireEvent.click(view.getByRole("button", { name: "Открыть практический план" }));
  expect(view.getByRole("region", { name: "Практический план: день 7" })).toBeVisible();
});

test("offers the map only when a practical map exists", async () => {
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  const day = { date: "2028-03-01", city: "Осака", items: [{ type: "activity", title: "Парк", map_place: { name: "Парк", latitude: 34.7, longitude: 135.5 } }] };
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ client_title: "Маршрут", start_date: day.date, end_date: day.date, participants: 1, days: [day], general_items: [] })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  expect(within(view.getByRole("navigation", { name: "Переход к дню" })).getByRole("link", { name: "День 1" })).toHaveAttribute("href", "#overview-day-2028-03-01");
  fireEvent.click(view.getByRole("button", { name: "Подробная карта" }));
  expect(view.getByText(/Карта дня/)).toBeVisible();
  expect(within(view.getByRole("navigation", { name: "Переход к дню" })).getByRole("link", { name: "День 1" })).toHaveAttribute("href", "#practical-day-2028-03-01");
  expect(scroll).toHaveBeenCalled();
});

test("returns from the practical plan to the overview", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ client_title: "Маршрут", start_date: "2028-03-01", end_date: "2028-03-01", participants: 1, days: [], general_items: [] })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  fireEvent.click(view.getByRole("button", { name: "Обзор поездки" }));
  expect(view.getByRole("heading", { name: "Программа по дням" })).toBeVisible();
});

test("practical events keep public notes and descriptions, replacing place lines with map pins", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Маршрут", start_date: "2028-03-01", end_date: "2028-03-07", participants: 1,
    days: Array.from({ length: 7 }, (_, index) => ({ date: `2028-03-0${index + 1}`, items: index ? [] : [
      { type: "transfer", subtype: "bus", title: "Переезд", description: "Описание", client_note: "Возьмите паспорт", location: "Адрес", map_url: "https://example.com/map", map_place: { name: "Вокзал", latitude: 35, longitude: 139 } },
      { type: "activity", title: "Прогулка", map_url: "https://example.com/fallback" },
    ] })), general_items: [],
  })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  expect(within(view.getByRole("navigation", { name: "Переход к дню" })).getByRole("link", { name: "День 7" })).toHaveAttribute("href", "#practical-day-2028-03-07");
  const transfer = view.getByRole("button", { name: /Переезд/ });
  fireEvent.click(transfer);
  const event = transfer.closest("li")!;
  const content = within(event);
  expect(content.getByText("Возьмите паспорт")).toBeVisible();
  expect(content.getByText("Описание")).toBeVisible();
  expect(content.queryByText("Адрес")).not.toBeInTheDocument();
  expect(content.getByText("Важная информация")).toBeVisible();
  expect(content.queryByRole("link", { name: /Карта/ })).not.toBeInTheDocument();
  expect(content.getByRole("link", { name: "Открыть точку в Google Maps: Вокзал" })).toHaveAttribute("href", "https://www.google.com/maps/search/?api=1&query=35%2C139");
  expect(within(view.getByRole("button", { name: "Выбрать событие: Прогулка" }).closest("li")!).getByRole("link", { name: /Карта/ })).toHaveAttribute("href", "https://example.com/fallback");
});

test("practical schedules retain a known arrival date and a single local time", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Маршрут", start_date: "2028-03-01", end_date: "2028-03-01", participants: 1,
    days: [{ date: "2028-03-01", items: [{ type: "flight", title: "Прибытие", end_time: "06:30", arrival_utc_offset_minutes: -210 }] }],
    general_items: [{ type: "flight", title: "Без даты отправления", end_time: "07:00", end_date: "2028-03-02" }, { type: "activity", title: "Место без точки", map_url: "https://example.com/map" }],
  })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  const arrival = view.getByRole("heading", { name: "Прибытие" }).closest("li")!;
  expect(arrival).toHaveTextContent("06:30");
  expect(arrival).not.toHaveTextContent("UTC");
  const general = view.getByRole("heading", { name: "Без даты отправления" }).closest("li")!;
  expect(general).toHaveTextContent("07:00");
  expect(general).toHaveTextContent(/2 марта 2028 г.*07:00/);
  expect(view.getByRole("link", { name: /Карта/ })).toHaveAttribute("href", "https://example.com/map");
});


test("practical transport shows known offsets without changing local times", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Маршрут", start_date: "2028-03-01", end_date: "2028-03-01", participants: 1,
    days: [{ date: "2028-03-01", items: [
      { type: "transfer", title: "Одна зона", start_time: "10:00", end_time: "12:00", departure_utc_offset_minutes: 180, arrival_utc_offset_minutes: 180 },
      { type: "activity", title: "Departure only", start_time: "08:00", end_time: "09:00", departure_utc_offset_minutes: 180 },
      { type: "activity", title: "Arrival only", start_time: "08:00", end_time: "09:00", arrival_utc_offset_minutes: -210 },
      { type: "train_bus", title: "Разные зоны", start_time: "13:00", end_time: "15:00", departure_utc_offset_minutes: -210, arrival_utc_offset_minutes: 540 },
      { type: "flight", title: "Неполная зона", start_time: "16:00", end_time: "18:00", departure_utc_offset_minutes: 180 },
    ] }], general_items: [],
  })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  const event = (title: string) => view.getByRole("heading", { name: title }).closest("li")!;
  const singleZone = view.getByRole("button", { name: /Одна зона/ }).closest("li")!;
  expect(singleZone).toHaveTextContent("10:00–12:00");
  expect(within(singleZone).getByText("2 ч")).toBeVisible();
  expect(singleZone).not.toHaveTextContent("UTC");
  for (const title of ["Departure only", "Arrival only"]) {
    expect(event(title)).toHaveTextContent("08:00–09:00");
    expect(event(title)).not.toHaveTextContent("UTC");
  }
  expect(within(event("Разные зоны")).getByText("13:00 UTC−03:30")).toBeVisible();
  expect(within(event("Разные зоны")).getByText("15:00 UTC+09:00")).toBeVisible();
  expect(within(event("Неполная зона")).getByText("16:00")).toBeVisible();
  expect(within(event("Неполная зона")).getByText("18:00")).toBeVisible();
});


test("labels checkout and only omits hotel years when both dates share a year", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Маршрут", start_date: "2028-03-01", end_date: "2028-03-02", participants: 1,
    days: [{ date: "2028-03-01", items: [] }, { date: "2028-03-02", items: [] }],
    general_items: [
      { type: "hotel", title: "Отель", check_in: "2028-03-01", check_out: "2028-03-02", check_in_time: "14:00", check_out_time: "11:00" },
      { type: "hotel", title: "Новый год", check_in: "2028-12-31", check_out: "2029-01-02" },
    ],
  })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  const checkout = within(view.getByRole("region", { name: "Практический план: день 2" }));
  expect(checkout.getByText("Выезд:")).toBeInTheDocument();
  expect(checkout.getByText("Заезд 1 марта, 14:00 · Выезд 2 марта, 11:00")).toBeVisible();
  expect(view.getByText("Заезд 31 декабря 2028 г. · Выезд 2 января 2029 г.")).toBeVisible();
  expect(checkout.queryByText("Начало:")).not.toBeInTheDocument();
});

test("opens event details for printing and restores the previous state", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Маршрут", start_date: "2028-03-01", end_date: "2028-03-01", participants: 1,
    days: [{ date: "2028-03-01", items: [
      { type: "activity", title: "Первое", description: "Первое описание", stages: [{ id: "one", title: "Этап один", notes: "Заметка" }] },
      { type: "activity", title: "Второе", description: "Второе описание" },
    ] }], general_items: [],
  })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  expect(view.getByText("Первое описание")).toBeVisible();
  expect(view.getByText("Второе описание")).toBeVisible();
  const program = view.getByText("Программа события · 1 этап").closest("details")!;
  const stage = view.getByText("Этап один").closest("details")!;
  expect(program).not.toHaveAttribute("open");
  expect(stage).not.toHaveAttribute("open");
  fireEvent(window, new Event("beforeprint"));
  expect(program).toHaveAttribute("open");
  expect(stage).toHaveAttribute("open");
  fireEvent(window, new Event("afterprint"));
  expect(program).not.toHaveAttribute("open");
  expect(stage).not.toHaveAttribute("open");
});


test("does not print an uncertain overnight date while retaining the arrival", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Маршрут", start_date: "2028-03-01", end_date: "2028-03-02", participants: 1,
    days: [{ date: "2028-03-01", items: [{ type: "transfer", title: "Ночной переезд", start_time: "23:00", end_time: "01:00", end_date: "2028-03-02", map_end_place: { name: "Прибытие", latitude: 35, longitude: 139 } }] }, { date: "2028-03-02", items: [] }], general_items: [],
  })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  const first = within(view.getByRole("region", { name: "Практический план: день 1" }));
  const second = within(view.getByRole("region", { name: "Практический план: день 2" }));
  expect(first.getByText("23:00")).toBeVisible();
  expect(first.getByText("01:00")).toBeVisible();
  expect(second.getByRole("heading", { name: "Прибытие: Ночной переезд" })).toBeVisible();
  expect(second.getByRole("link", { name: "Открыть точку в Google Maps: Прибытие" })).toBeVisible();
});

test("keeps day maps visible and groups real resources in independent categories", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Маршрут", start_date: "2026-11-20", end_date: "2026-11-20", participants: 1,
    days: [{ date: "2026-11-20", items: [
      { type: "flight", title: "Билет", external_url: "https://example.com/ticket", map_place: { name: "Аэропорт", latitude: 35, longitude: 139 } },
      { type: "hotel", title: "Отель", external_url: "https://example.com/hotel" },
    ] }], general_items: [],
  })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  expect(view.getByRole("heading", { name: "Полезные ссылки" })).toBeVisible();
  const transport = view.getByText(/Транспорт и билеты/).closest("details")!;
  const hotel = view.getByText(/Проживание/).closest("details")!;
  expect(within(transport).getByText("1 ссылка")).toBeVisible();
  expect(view.getByText("Ссылки на ресурсы и бронирования из программы поездки.")).toBeVisible();
  fireEvent.click(within(transport).getByText(/Транспорт и билеты/));
  fireEvent.click(within(hotel).getByText(/Проживание/));
  expect(transport).toHaveAttribute("open");
  expect(hotel).toHaveAttribute("open");
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  expect(view.getByRole("heading", { name: "Карта дня" })).toBeVisible();
  expect(await view.findByRole("img", { name: "Карта мест дня" })).toBeVisible();
});

test("only suppresses proven map duplicates and preserves other resources and malformed escapes", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Маршрут", start_date: "2028-03-01", end_date: "2028-03-01", participants: 1,
    days: [{ date: "2028-03-01", items: [
      { type: "activity", title: "Точка", map_place: { name: "Paris", latitude: 48.8566, longitude: 2.3522 }, external_url: "https://www.google.com/maps/search/?api=1&query=48.8566%2C2.3522", booking_url: "https://example.com/book" },
      { type: "activity", title: "Другое место", map_place: { name: "Paris", latitude: 48.8566, longitude: 2.3522 }, external_url: "https://www.google.com/maps/search/?api=1&query=Paris%20airport" },
      { type: "activity", title: "Процент", external_url: "https://www.google.com/maps/search/?q=100%25" },
      { type: "activity", title: "Другая точка на карте", map_place: { name: "Paris", latitude: 48.8566, longitude: 2.3522 }, external_url: "https://www.google.com/maps/place/Other/@48.8566,2.3522,12z" },
      { type: "activity", title: "Интервал", start_time: "17:00", end_time: "19:00", end_date: "2028-03-01" },
    ] }], general_items: [],
  })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  const first = within(view.getByRole("heading", { name: "Точка" }).closest("li")!);
  expect(first.queryByRole("link", { name: /Открыть ресурс/ })).not.toBeInTheDocument();
  expect(first.getByRole("link", { name: /Бронирование/ })).toHaveAttribute("href", "https://example.com/book");
  expect(within(view.getByRole("heading", { name: "Другое место" }).closest("li")!).getByRole("link", { name: /Открыть ресурс/ })).toHaveAttribute("href", expect.stringContaining("Paris%20airport"));
  expect(within(view.getByRole("heading", { name: "Процент" }).closest("li")!).getByRole("link", { name: /Открыть ресурс/ })).toHaveAttribute("href", expect.stringContaining("100%25"));
  expect(within(view.getByRole("heading", { name: "Другая точка на карте" }).closest("li")!).getByRole("link", { name: /Открыть ресурс/ })).toHaveAttribute("href", expect.stringContaining("/place/Other/"));
  expect(view.getByRole("heading", { name: "Интервал" }).closest("li")).toHaveTextContent("17:00–19:00");
});

test("long descriptions expand and collapse based on rendered overflow", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Маршрут", start_date: "2028-03-01", end_date: "2028-03-01", participants: 1,
    days: [{ date: "2028-03-01", items: [{ type: "activity", title: "Событие", description: "Длинное описание", client_note: "Важный текст" }] }], general_items: [],
  })));
  const scroll = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(80);
  const client = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(40);
  try {
    const { container } = render(await Page({ params }));
    const view = within(container);
    fireEvent.click(view.getByRole("button", { name: "Практический план" }));
    expect(view.getByText("Важный текст")).toBeVisible();
    fireEvent.click(view.getByRole("button", { name: "Показать полностью" }));
    expect(view.getByRole("button", { name: "Свернуть" })).toBeVisible();
    fireEvent.click(view.getByRole("button", { name: "Свернуть" }));
    expect(view.getByRole("button", { name: "Показать полностью" })).toBeVisible();
  } finally { scroll.mockRestore(); client.mockRestore(); }
});


test("does not invent a title for a practical day without one", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Trip", start_date: "2028-03-01", end_date: "2028-03-01", participants: 1,
    days: [{ date: "2028-03-01", items: [] }], general_items: [],
  })));
  const { container } = render(await Page({ params }));
  const view = within(container);
  fireEvent.click(view.getByRole("button", { name: "Практический план" }));
  const day = within(view.getByRole("region", { name: "Практический план: день 1" }));
  expect(day.queryByRole("heading", { name: "Программа дня" })).not.toBeInTheDocument();
  expect(day.getByText(/2028.*\u00b7.*\u0441\u0440/)).toBeVisible();
});


test("distinguishes an event resource from its booking link", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    client_title: "Trip", start_date: "2028-03-01", end_date: "2028-03-01", participants: 1,
    days: [{ date: "2028-03-01", items: [{ type: "activity", title: "Museum", external_url: "https://example.com/info", booking_url: "https://example.com/booking" }] }], general_items: [],
  })));
  const { container } = render(await Page({ params }));
  const resources = within(within(container).getByRole("region", { name: "Полезные ссылки" }));
  fireEvent.click(resources.getByText("Экскурсии и впечатления"));
  expect(resources.getByRole("link", { name: "Museum" })).toHaveAttribute("href", "https://example.com/info");
  expect(resources.getByRole("link", { name: "Museum — Бронирование / оплата" })).toHaveAttribute("href", "https://example.com/booking");
  expect(resources.getAllByRole("link")).toHaveLength(2);
  expect(resources.getAllByRole("link").every(link => !link.closest("li")!.querySelector("p"))).toBe(true);
});
