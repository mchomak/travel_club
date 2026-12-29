import { expect, test } from "vitest";
import { mergeDraft, rebaseDraft } from "./draft-merge";
import { newItem, newTrip, emptyDay } from "./trip-ui";
import type { TripInput } from "./contracts";

const day = emptyDay("2027-01-03");
const first = { ...newItem("activity", day, "EUR", day.date), title: "Тур" };
const second = { ...newItem("activity", day, "RUB", day.date), position: 1 };
const base: TripInput = {
  ...newTrip(), start_date: day.date, end_date: day.date, days: [day],
  items: [first, second], rates: [{ currency: "EUR", rate: "100" }],
};

test("UUIDs survive server ordering, independent edits and normalized money", () => {
  const local = { ...base, items: [{ ...first, unit_price: "2" }, second] };
  const server = { ...base, items: [{ ...second, unit_price: "8" }, { ...first, unit_price: "0.00", title: "A" }] };
  const { draft, conflicts } = mergeDraft(base, local, server);
  expect(conflicts).toEqual([]);
  expect(draft.items).toContainEqual({ ...first, unit_price: "2", title: "A" });
  expect(draft.items).toContainEqual({ ...second, unit_price: "8" });
});

test("in-flight edits inherit generated days and the normalized server values", () => {
  const generated = emptyDay("2027-01-04");
  const latest = { ...base, items: [{ ...first, title: "После" }, second] };
  const saved = { ...base, days: [day, generated], items: [{ ...first, unit_price: "0.00" }, second] };
  expect(rebaseDraft(base, latest, saved)).toMatchObject({
    days: [day, generated], items: [{ title: "После", unit_price: "0.00" }, second],
  });
});

test("resolving a deletion keeps unrelated edits on both sides", () => {
  const local = { ...base, internal_note: "L", items: [{ ...first, unit_price: "2" }, second] };
  for (const items of [[second]]) {
    const server = { ...base, client_note: "S", items };
    const ours = mergeDraft(base, local, server, "local");
    expect(ours.conflicts[0].path).toContain(first.id);
    expect(ours.draft).toMatchObject({ internal_note: "L", client_note: "S" });
    expect(ours.draft.items).toContainEqual(local.items[0]);
    expect(mergeDraft(base, local, server, "server").draft).toMatchObject({
      internal_note: "L", client_note: "S", items,
    });
  }
});

test("a rate or participant count and dependent prices require a joint choice", () => {
  const local = { ...base, items: [{ ...first, unit_price: "2", title: "Edited" }, second] };
  for (const server of [
    { ...base, rates: [{ currency: "EUR", rate: "112" }] },
    { ...base, participants: 5 },
  ]) {
    const ours = mergeDraft(base, local, server, "local");
    expect(ours.conflicts.length).toBeGreaterThan(0);
    expect(ours.draft).toEqual(local);
    expect(mergeDraft(base, local, server, "server").draft)
      .toEqual({ ...server, items: [{ ...first, title: "Edited" }, second] });
  }
});

test("simultaneous list reorder and date/event conflicts require a choice", () => {
  const notes = ["a", "b", "c"].map(id => ({ id, text: id }));
  const withNotes = { ...base, notes };
  const moved = { ...withNotes, notes: [notes[1], notes[0], notes[2]] };
  const remote = { ...withNotes, notes: [notes[0], notes[2], notes[1]] };
  expect(mergeDraft(withNotes, moved, remote).conflicts[0].path).toContain("notes");
  const shortened = { ...base, start_date: "2027-01-04", end_date: "2027-01-04" };
  const changed = { ...base, items: [{ ...first, title: "Новый" }, second], client_note: "S" };
  const ours = mergeDraft(base, shortened, changed, "local");
  expect(ours.conflicts.length).toBeGreaterThan(0);
  expect(ours.draft).toEqual({ ...shortened, client_note: "S" });
  expect(mergeDraft(base, shortened, changed, "server").draft).toEqual(changed);
});


test("resolving a server range reduction restores whole days and events by both day references", () => {
  const end = { ...emptyDay("2027-01-04"), title: "Второй день" };
  const morning = { ...second, day_id: end.id };
  const overnight = { ...first, end_day_id: end.id };
  const untouched = newItem("meal", end, "RUB", end.date);
  const twoDays = { ...base, end_date: end.date, days: [day, end], items: [morning, overnight, untouched] };
  const local = { ...twoDays, items: [{ ...morning, title: "Завтрак" }, { ...overnight, title: "Поезд" }, untouched] };
  const server = { ...base, days: [{ ...day, title: "День на сервере" }], items: [] };
  const ours = mergeDraft(twoDays, local, server, "local");
  expect(ours.conflicts.length).toBeGreaterThan(0);
  expect(ours.draft.days).toEqual([server.days[0], end]);
  expect(ours.draft.items).toEqual(local.items);
  expect(ours.draft.end_date).toBe(end.date);
  expect(mergeDraft(twoDays, local, server, "server").draft).toEqual(server);
});

test("concurrent extension with distinct UUIDs for one date retains both events on the server day", () => {
  const extra = emptyDay("2027-01-04");
  const remote = { ...emptyDay(extra.date), title: "На сервере" };
  const localEvent = newItem("meal", extra, "RUB", extra.date);
  const serverEvent = newItem("activity", remote, "RUB", remote.date);
  const local = { ...base, end_date: extra.date, days: [day, { ...extra, title: "Мой день" }],
    items: [{ ...first, end_day_id: extra.id }, second, localEvent] };
  const server = { ...base, end_date: extra.date, days: [day, remote], items: [first, second, serverEvent] };
  for (const choice of ["local", "server"] as const) {
    const { conflicts, draft } = mergeDraft(base, local, server, choice);
    expect(conflicts.length).toBeGreaterThan(0);
    expect(draft.days).toEqual([day, { ...remote, title: choice === "local" ? "Мой день" : "На сервере" }]);
    expect(draft.items).toContainEqual({ ...first, end_day_id: remote.id });
    expect(draft.items).toContainEqual({ ...localEvent, day_id: remote.id });
    expect(draft.items).toContainEqual(serverEvent);
  }
});


test("a pricing mode switch cannot reinterpret another editor's percentage", () => {
  const initial: TripInput = { ...base, pricing_mode: "markup", pricing_percent: "10" };
  const local = { ...initial, pricing_percent: "50", internal_note: "L" };
  const server: TripInput = { ...initial, pricing_mode: "target_margin", client_note: "S" };
  const ours = mergeDraft(initial, local, server, "local");
  expect(ours.conflicts[0]?.path).toBe("pricing_mode");
  expect(ours.draft).toEqual({ ...local, client_note: "S" });
  expect(mergeDraft(initial, local, server, "server").draft).toEqual({ ...server, internal_note: "L" });
});


test("choosing a hotel price also selects the stay's linked calendar days, preserving both notes", () => {
  const tomorrow = emptyDay("2027-01-04"), after = emptyDay("2027-01-05");
  const hotel = { ...newItem("hotel", day, "RUB", day.date), end_day_id: tomorrow.id, unit_price: "100" };
  const initial = { ...base, days: [day, tomorrow, after], end_date: after.date, items: [hotel] };
  const moved = { ...hotel, day_id: tomorrow.id, end_day_id: after.id, position: 4,
    check_in: tomorrow.date, check_out: after.date, internal_note: "New room" };
  const repriced = { ...hotel, unit_price: "200", client_note: "Check in after noon" };
  for (const [left, right] of [[moved, repriced], [repriced, moved]]) {
    const local = { ...initial, items: [left] }, server = { ...initial, items: [right] };
    for (const choice of ["server", "local"] as const) {
      const { draft, conflicts } = mergeDraft(initial, local, server, choice);
      expect(conflicts).not.toHaveLength(0);
      expect(draft.items).toEqual([{ ...(choice === "local" ? left : right),
        internal_note: moved.internal_note, client_note: repriced.client_note }]);
    }
  }
});

test("a hotel price choice keeps an independent same-day reorder", () => {
  const hotel = { ...newItem("hotel", day, "RUB", day.date), unit_price: "100" };
  const initial = { ...base, items: [hotel] };
  const local = { ...initial, items: [{ ...hotel, position: 3, unit_price: "150" }] };
  const server = { ...initial, items: [{ ...hotel, unit_price: "200" }] };
  expect(mergeDraft(initial, local, server, "server").draft.items).toEqual([{ ...hotel, position: 3, unit_price: "200" }]);
});

test("same price and markup edits retain the latest local value when modes are unchanged", () => {
  const local = { ...base, pricing_percent: "15", items: [{ ...first, unit_price: "12" }, second] };
  const server = { ...base, pricing_percent: "20", items: [{ ...first, unit_price: "18" }, second] };
  const { draft, conflicts } = mergeDraft(base, local, server);
  expect(conflicts).toEqual([]);
  expect(draft.pricing_percent).toBe("15");
  expect(draft.items[0].unit_price).toBe("12");
});

test("same quantity and time edits preserve latest values and independent remote notes", () => {
  const local = { ...base, items: [{ ...first, quantity: "2", start_time: "09:00" }, second] };
  const server = { ...base, client_note: "Remote", items: [{ ...first, quantity: "3", start_time: "10:00" }, second] };
  const { draft, conflicts } = mergeDraft(base, local, server);
  expect(conflicts).toEqual([]);
  expect(draft.client_note).toBe("Remote");
  expect(draft.items[0]).toMatchObject({ quantity: "2", start_time: "09:00" });
});

test("ordinary concurrent strings use local values while retaining independent changes", () => {
  const local = { ...base, client_title: "Local", items: [{ ...first, location: "Local place" }, second] };
  const server = { ...base, client_title: "Remote", internal_note: "Remote note", items: [{ ...first, location: "Remote place" }, second] };
  const { draft, conflicts } = mergeDraft(base, local, server);
  expect(conflicts).toEqual([]);
  expect(draft.client_title).toBe("Local");
  expect(draft.internal_note).toBe("Remote note");
  expect(draft.items[0].location).toBe("Local place");
});
