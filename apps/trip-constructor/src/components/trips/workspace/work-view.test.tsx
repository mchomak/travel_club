import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { TripInput } from "@/lib/contracts";
import { emptyDay, newItem, newTrip } from "@/lib/trip-ui";
import { WorkView } from "./work-view";

afterEach(cleanup);

function fixture(): TripInput {
  const day = { ...emptyDay("2028-02-29"), title: "Париж", internal_note: "День внутри" };
  const item = { ...newItem("excursion", day, "RUB", day.date), title: "Музей", internal_note: "Событие внутри" };
  return { ...newTrip(), internal_note: "Поездка внутри", days: [day], items: [item], rates: [], notes: [], tasks: [], contacts: [] };
}
function setup(initial = fixture()) {
  const changes = vi.fn(); const onDay = vi.fn(); const onItem = vi.fn(); const onInvalidChange = vi.fn();
  function Harness() {
    const [trip, setTrip] = useState(initial);
    return <WorkView trip={trip} onChange={next => { changes(next); setTrip(next); }} onTrip={vi.fn()} onDay={onDay} onItem={onItem} onInvalidChange={onInvalidChange} />;
  }
  render(<Harness />);
  return { changes, onDay, onItem, onInvalidChange };
}

test("note fields resize with their rendered content and shrink after editing", () => {
  const height = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
    return (this as HTMLTextAreaElement).value?.length > 20 ? 180 : 60;
  });
  try {
    setup();
    const note = screen.getByLabelText("Внутренняя заметка поездки");
    expect(note).toHaveAttribute("rows", "3");
    expect(note).toHaveStyle({ height: "62px" });
    fireEvent.change(note, { target: { value: "Длинная заметка с переносами текста" } });
    expect(note).toHaveStyle({ height: "182px" });
    fireEvent.change(note, { target: { value: "Коротко" } });
    expect(note).toHaveStyle({ height: "62px" });
  } finally { height.mockRestore(); }
});

test("independent records come before the list of notes attached to the itinerary", () => {
  setup();
  const owner = screen.getByLabelText("Внутренняя заметка поездки");
  for (const label of ["Новая заметка", "Новое дело", "Имя нового контакта"]) {
    expect(screen.getByLabelText(label).compareDocumentPosition(owner) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
});

test("owner notes edit source fields, retain focus when cleared, and navigate", () => {
  const trip = fixture(); const { changes, onDay, onItem } = setup(trip);
  const input = screen.getByLabelText("Внутренняя заметка дня Париж"); input.focus();
  fireEvent.change(input, { target: { value: "" } });
  expect(input).toHaveFocus();
  expect(changes.mock.lastCall?.[0].days[0].internal_note).toBe("");
  fireEvent.change(input, { target: { value: "Новая" } });
  expect(changes.mock.lastCall?.[0].days[0].internal_note).toBe("Новая");
  fireEvent.change(screen.getByLabelText("Внутренняя заметка события Музей"), { target: { value: "Другая" } });
  expect(changes.mock.lastCall?.[0].items[0].internal_note).toBe("Другая");
  fireEvent.click(screen.getByRole("button", { name: /\u0414\u0435\u043d\u044c/ }));
  fireEvent.click(screen.getByRole("button", { name: /\u0421\u043e\u0431\u044b\u0442\u0438\u0435/ }));
  expect(onDay).toHaveBeenCalledWith(trip.days[0].id); expect(onItem).toHaveBeenCalledWith(trip.items[0].id);
});

test("records can be edited, checked, deleted and restored without reverting other edits", () => {
  const { changes } = setup();
  const newNote = screen.getByLabelText("Новая заметка");
  expect(newNote.tagName).toBe("TEXTAREA");
  expect(newNote).toHaveAttribute("rows", "1");
  expect(newNote).toHaveAttribute("maxLength", "8000");
  fireEvent.change(newNote, { target: { value: "Помнить\nвзять билеты" } });
  fireEvent.click(screen.getByRole("button", { name: "Добавить заметку" }));
  fireEvent.change(screen.getByLabelText("Новое дело"), { target: { value: "Позвонить" } });
  fireEvent.click(screen.getByRole("button", { name: "Добавить" }));
  fireEvent.click(screen.getByLabelText("Выполнено: Позвонить"));
  fireEvent.change(screen.getByLabelText("Имя нового контакта"), { target: { value: "Гид" } });
  fireEvent.click(screen.getByRole("button", { name: "Добавить контакт" }));
  fireEvent.click(screen.getByRole("button", { name: "Удалить заметку" }));
  fireEvent.change(screen.getByLabelText("Роль контакта 1"), { target: { value: "Организатор" } });
  fireEvent.click(screen.getByRole("button", { name: "Отменить" }));
  expect(screen.getByLabelText("Отдельная заметка 1")).toHaveValue("Помнить\nвзять билеты");
  expect(screen.getByLabelText("Выполнено: Позвонить")).toBeChecked();
  expect(changes.mock.lastCall?.[0].contacts[0]).toMatchObject({ name: "Гид", role: "Организатор" });
  fireEvent.click(screen.getByRole("button", { name: "Удалить дело 1" }));
  fireEvent.click(screen.getByRole("button", { name: "Отменить" }));
  expect(screen.getByLabelText("Выполнено: Позвонить")).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "Удалить контакт 1" }));
  fireEvent.click(screen.getByRole("button", { name: "Отменить" }));
  expect(screen.getByLabelText("Имя контакта 1")).toHaveValue("Гид");
});

test("clearing required fields keeps the last valid draft while retaining focus and new input", () => {
  const trip = { ...fixture(), notes: [{ id: "note", text: "Заметка" }], tasks: [{ id: "task", text: "Дело", done: false }], contacts: [{ id: "contact", name: "Имя", role: "", details: "" }] };
  const { changes, onInvalidChange } = setup(trip);
  for (const [label, collection, field] of [
    ["Отдельная заметка 1", "notes", "text"],
    ["Дело 1", "tasks", "text"],
    ["Имя контакта 1", "contacts", "name"],
  ] as const) {
    const input = screen.getByLabelText(label);
    input.focus();
    const count = changes.mock.calls.length;
    fireEvent.change(input, { target: { value: "" } });
    expect(input).toHaveValue("");
    expect(input).toHaveFocus();
    expect(changes).toHaveBeenCalledTimes(count);
    expect(onInvalidChange).toHaveBeenLastCalledWith(true);
    expect(input).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(input, { target: { value: "  " } });
    expect(input).toHaveValue("  ");
    expect(changes).toHaveBeenCalledTimes(count);
    fireEvent.change(input, { target: { value: "Новое" } });
    expect(input).toHaveFocus();
    expect(changes.mock.lastCall?.[0][collection][0][field]).toBe("Новое");
    expect(onInvalidChange).toHaveBeenLastCalledWith(false);
  }
});

test("unfinished new records block navigation until added or cleared", () => {
  const { onInvalidChange } = setup();
  const note = screen.getByLabelText("Новая заметка");
  const task = screen.getByLabelText("Новое дело");
  const contact = screen.getByLabelText("Имя нового контакта");
  fireEvent.change(note, { target: { value: "Заметка" } });
  fireEvent.change(task, { target: { value: "Дело" } });
  fireEvent.change(contact, { target: { value: " " } });
  expect(onInvalidChange).toHaveBeenLastCalledWith(true);
  expect(screen.getByText(/Новая запись ещё не добавлена/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Добавить заметку" }));
  fireEvent.click(screen.getByRole("button", { name: "Добавить" }));
  expect(onInvalidChange).toHaveBeenLastCalledWith(true);
  fireEvent.change(contact, { target: { value: "" } });
  expect(onInvalidChange).toHaveBeenLastCalledWith(false);
});
