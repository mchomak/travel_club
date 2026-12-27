import { expect, test, vi } from "vitest";
import type { TripDocument, TripInput } from "./contracts";
import { DraftSession } from "./draft-session";
import { calculateTrip } from "./pricing";
import { tripDirection } from "./trip-direction";
import { emptyDay, newItem, newTrip } from "./trip-ui";
import { tripApi, tripInput, validationPrompt } from "./trips";

test("the editable draft retains the chosen cover and day photo", () => {
  const trip = newTrip();
  const day = { ...emptyDay(trip.start_date), photo_id: "thai-train" };
  const input = { ...trip, cover_photo_id: "tropical-coast", days: [day], items: [], rates: [] };
  const saved = { ...input, id: "trip", version: 2, created_at: "", updated_at: "",
    created_by: "user", calculation: calculateTrip(input) };
  expect(tripInput(saved)).toMatchObject({
    cover_photo_id: "tropical-coast", days: [{ photo_id: "thai-train" }],
  });
});

function savedTrip(input: TripInput, version: number): TripDocument {
  const calculation = calculateTrip(input);
  return {
    ...input, id: "trip", version, created_at: "", updated_at: "", created_by: "user", calculation,
    items: input.items.map((item, index) => ({ ...item, ...calculation.items[index] })),
  };
}

test("saving just a price and reopening preserves the working lists and the client edition", async () => {
  const day = { ...emptyDay("2027-04-01"), title: "Route day", client_title: "Client day", photo_id: "thai-train" };
  const item = {
    ...newItem("activity", day, "RUB", day.date), title: "Route event", description: "Route description",
    client_title: "Client event", client_description: "", client_meeting_instructions: "Meet at the entrance",
    client_icon: "museum", client_icon_color: "clay", client_text_color: "navy", unit_price: "100.00",
  } as const;
  const input: TripInput = {
    ...newTrip(), start_date: day.date, end_date: day.date, days: [day], items: [item], rates: [],
    cover_photo_id: "tropical-coast", client_intro_color: "forest", client_background: "cream",
    notes: [
      { id: "60064e33-9ea1-4a23-9eac-4c4a9942aca3", text: "First private note" },
      { id: "9123da0a-c18e-4d48-86e3-26641fbd4107", text: "Second private note" },
    ],
    tasks: [{ id: "a39e48ea-e1a9-412a-8da2-f8833c59244f", text: "Confirm pickup", done: false }],
    contacts: [{ id: "6d67d36f-b8a1-4fb7-b937-72678efc8ca7", name: "Guide", role: "Local guide", details: "guide@example.test" }],
  };
  const priced = { ...input, items: [{ ...item, unit_price: "125.75" }] };
  const inherited = { ...priced, items: [{ ...priced.items[0], client_description: null }] };
  const fetchMock = vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json(savedTrip(input, 7)))
    .mockResolvedValueOnce(Response.json(savedTrip(priced, 8)))
    .mockResolvedValueOnce(Response.json(savedTrip(priced, 8)))
    .mockResolvedValueOnce(Response.json(savedTrip(inherited, 9)));
  try {
    const session = new DraftSession(await tripApi.get("trip"), tripApi.save);
    session.change({ ...session.draft, items: session.draft.items.map(event => ({ ...event, unit_price: "125.75" })) });
    await session.save();

    const [url, request] = fetchMock.mock.calls[1];
    const put = JSON.parse(request?.body as string);
    expect(url).toBe("/api/trips/trip?confirm_date_removal=false");
    expect(request?.method).toBe("PUT");
    expect(put).toMatchObject({ ...priced, version: 7 });
    expect(put).not.toHaveProperty("calculation");
    expect(put.items[0]).not.toHaveProperty("normalized_amount");

    const reopened = new DraftSession(await tripApi.get("trip"), tripApi.save);
    expect(reopened.draft).toMatchObject(priced);
    reopened.change({ ...reopened.draft, items: reopened.draft.items.map(event => ({ ...event, client_description: null })) });
    await reopened.save();
    expect(JSON.parse(fetchMock.mock.calls[3][1]?.body as string)).toMatchObject({ ...inherited, version: 8 });
    expect(reopened.draft).toMatchObject(inherited);
  } finally {
    fetchMock.mockRestore();
  }
});

test("legacy omissions remain absent from JSON and explicit collection and style clears survive", () => {
  const day = emptyDay("2027-04-01");
  const item = newItem("activity", day, "RUB", day.date);
  const input: TripInput = { ...newTrip(), start_date: day.date, end_date: day.date, days: [day], items: [item], rates: [] };
  const legacy = JSON.parse(JSON.stringify(tripInput(savedTrip(input, 1))));
  for (const key of ["notes", "tasks", "contacts", "client_intro_color", "client_background"]) {
    expect(legacy).not.toHaveProperty(key);
  }
  expect(legacy.days[0]).not.toHaveProperty("client_title");
  for (const key of ["client_title", "client_description", "client_meeting_instructions", "client_icon", "client_icon_color", "client_text_color"]) {
    expect(legacy.items[0]).not.toHaveProperty(key);
  }

  const cleared: TripInput = {
    ...input, notes: [], tasks: [], contacts: [], client_intro_color: null, client_background: null,
    days: [{ ...day, client_title: null }],
    items: [{ ...item, client_title: null, client_description: null, client_meeting_instructions: null,
      client_icon: null, client_icon_color: null, client_text_color: null }],
  };
  expect(JSON.parse(JSON.stringify(tripInput(savedTrip(cleared, 2))))).toMatchObject(cleared);
});

test("the header direction follows dated geography and preserves return stops", () => {
  const first = { ...emptyDay("2027-04-01"), country: "Япония", city: "Киото", place: "Гион" };
  const second = { ...first, id: "second-day", date: "2027-04-02" };
  const third = { ...emptyDay("2027-04-03"), country: "Япония", city: "Осака" };
  const fourth = { ...first, id: "fourth-day", date: "2027-04-04" };
  const outside = { ...emptyDay("2027-04-05"), city: "Токио" };
  expect(tripDirection({ start_date: first.date, end_date: fourth.date, days: [third, fourth, outside, second, first], items: [] }))
    .toBe("Гион, Киото, Япония → Осака, Япония → Гион, Киото, Япония");
});

test("the header direction uses dated transport endpoints and mapped places for days without a named destination", () => {
  const first = emptyDay("2027-04-01");
  const second = emptyDay("2027-04-02");
  const flight = {
    ...newItem("flight", first, "RUB", first.date), start_time: "22:00", end_time: "04:00", end_day_id: second.id,
    departure_city: "Париж", departure_country_code: "FR", arrival_city: "Осака", arrival_country_code: "JP",
  };
  const event = {
    ...newItem("activity", second, "RUB", second.date), start_time: "09:00",
    map_place: { name: "Замок Осаки", address: "", latitude: 34.69, longitude: 135.53, provider: "manual" as const },
  };
  expect(tripDirection({ start_date: first.date, end_date: second.date, days: [second, first], items: [event, flight] }))
    .toBe("Париж, Франция → Осака, Япония → Замок Осаки");
  expect(tripDirection({ start_date: second.date, end_date: second.date, days: [{ ...second, map_start: event.map_place }], items: [] }))
    .toBe("Замок Осаки");
  expect(tripDirection({ start_date: first.date, end_date: first.date, days: [{ ...first, title: "Программа дня" }], items: [] }))
    .toBe("");
});

test("the header direction keeps a same-day arrival when the day already has geography", () => {
  const day = { ...emptyDay("2027-04-01"), country: "Япония", city: "Киото", place: "Гион" };
  const transfer = {
    ...newItem("transfer", day, "RUB", day.date), start_time: "14:00", end_time: "15:00",
    departure_city: "Киото", departure_country_code: "JP", arrival_city: "Осака", arrival_country_code: "JP",
  };
  const evening = { ...newItem("activity", day, "RUB", day.date), start_time: "18:00", location: "Дотонбори" };
  const trip = { start_date: day.date, end_date: day.date, days: [day], items: [evening, transfer] };
  expect(tripDirection(trip)).toBe("Гион, Киото, Япония → Киото, Япония → Осака, Япония → Дотонбори");
  expect(tripDirection({ ...trip, days: [{ ...day, country: "", city: "Осака", place: "" }] }))
    .toBe("Киото, Япония → Осака, Япония → Дотонбори");
});

test("the header direction includes saved transport labels for endpoints without coordinates", () => {
  const day = emptyDay("2027-04-01");
  const transfer = {
    ...newItem("transfer", day, "RUB", day.date),
    departure_label: "  Киото, центральный вокзал  ", arrival_label: "Гостиница в Гионе",
    start_time: "08:00", end_time: "08:45",
  };
  expect(tripDirection({ start_date: day.date, end_date: day.date, days: [day], items: [transfer] }))
    .toBe("Киото, центральный вокзал → Гостиница в Гионе");
});

test("a saved flight and subtype survive reopening as an editable trip", () => {
  const input = newTrip();
  const day = emptyDay(input.start_date);
  const flight = { ...newItem("flight", day, input.base_currency, input.start_date), airport_before_minutes: 90, airport_after_minutes: 0 };
  const transport = { ...newItem("transfer", day, input.base_currency, input.start_date), subtype: "train" as const };
  const saved = { ...input, days: [day], rates: [], items: [flight, transport] } as unknown as TripDocument;

  expect(tripInput(saved).items).toEqual([
    expect.objectContaining({ airport_before_minutes: 90, airport_after_minutes: 0 }),
    expect.objectContaining({ subtype: "train" }),
  ]);
});

test("flight cities, transport labels and pending transfer snapshot survive edit-save", () => {
  const input = newTrip(), day = emptyDay(input.start_date);
  const item = { ...newItem("transfer", day, "RUB", day.date),
    departure_country_code: "RU", departure_city: "Москва", arrival_country_code: "CN", arrival_city: "Пекин",
    departure_label: "Терминал", arrival_label: "Отель", price_pending: true, included: false,
    auto_transfer: { from_key: "day:start", to_key: "day:end", mode: "drive" as const,
      duration_seconds: 540, source_signature: '[[1,2,"14:00"],[3,4,"15:00"]]' } };
  const doc = { ...input, days: [day], rates: [], items: [{ ...item,
    original_amount: "0", rate_used: "1", normalized_amount: "0" }] } as unknown as TripDocument;
  expect(tripInput(doc).items[0]).toMatchObject(item);
});

test("places and day route choices survive the editable draft roundtrip", () => {
  const input = newTrip();
  const place = { name: "Hotel", address: "Tokyo", latitude: 35.68, longitude: 139.76, provider: "manual" as const };
  const day = { ...emptyDay(input.start_date), map_start: place, map_end: place,
    map_leg_modes: [{ from_key: "day:start", to_key: "day:end", mode: "walk" as const }] };
  const item = { ...newItem("flight", day, "RUB", day.date), map_place: place,
    map_end_place: { ...place, name: "Airport" } };
  const saved = { ...input, days: [day], rates: [], items: [item] } as unknown as TripDocument;

  const draft = tripInput(saved);
  expect(draft.days[0]).toEqual(day);
  expect(draft.items[0]).toMatchObject(item);
  const repeated = { ...saved, ...draft,
    items: draft.items.map(item => ({ ...item, original_amount: "0", rate_used: "1", normalized_amount: "0" })) };
  expect(tripInput(repeated).items[0]).toMatchObject(item);
});


test("editable draft preserves explicit link sharing and defaults legacy links to private", () => {
  const input = newTrip(), day = emptyDay(input.start_date);
  const item = { ...newItem("flight", day, "RUB", day.date), external_url: "https://example.com", publish_external_url: true };
  const saved = { ...input, days: [day], rates: [], items: [item] } as unknown as TripDocument;
  expect(tripInput(saved).items[0].publish_external_url).toBe(true);
  const legacy = { ...saved, items: [{ ...item, publish_external_url: undefined }] } as unknown as TripDocument;
  expect(tripInput(legacy).items[0].publish_external_url).toBe(false);
});

test("validationPrompt includes only selected issues, human context and preservation constraints", () => {

    const trip = { days: [{ id: "d", date: "2027-04-01", title: "День" }], items: [{ id: "i", title: "Музей", day_id: "d" }] } as TripDocument;
    const issues = [
      { id: "a", code: "missing", category: "client", severity: "warning", title: "Описание", message: "Добавьте описание", path: "/trip/items/0", day_id: "d", item_id: "i" },
      { id: "b", code: "other", category: "client", severity: "info", title: "Не выбрано", message: "Текст", path: "/trip" },
    ];
    const prompt = validationPrompt(trip, issues, ["a"]);
    expect(prompt).toContain("2027-04-01");
    expect(prompt).toContain("Музей");
    expect(prompt).toContain("UUID");
    expect(prompt).toContain("полный JSON");
    expect(prompt).not.toContain("Не выбрано");
});


test("duplicate carries explicit independent working-list options", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } }));
  try {
    await tripApi.duplicate("trip", 4, "user", { includeTasks: true, includeContacts: false });
    expect(fetchMock).toHaveBeenCalledWith("/api/trips/trip/duplicate?expected_version=4&include_tasks=true&include_contacts=false", expect.objectContaining({ method: "POST" }));
  } finally { fetchMock.mockRestore(); }
});
