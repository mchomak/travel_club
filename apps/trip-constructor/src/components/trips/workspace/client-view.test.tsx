import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { TripInput } from "@/lib/contracts";
import { emptyDay, newItem, newTrip } from "@/lib/trip-ui";
import { ClientView } from "./client-view";

vi.mock("../photo-field", () => ({ PhotoField: ({ label }: { label: string }) => <div>{label}</div> }));
afterEach(cleanup);

test("client text overrides retain working descriptions and restore inheritance", () => {
  const day = { ...emptyDay("2028-02-29"), title: "Париж" };
  const item = { ...newItem("excursion", day, "RUB", day.date), title: "Музей", description: "Рабочее описание" };
  const initial: TripInput = { ...newTrip(), days: [day], items: [item], rates: [] };
  const changed = vi.fn();
  function Harness() {
    const [trip, setTrip] = useState(initial);
    return <ClientView trip={trip} tripId="trip" onChange={value => { changed(value); setTrip(value); }} onBack={vi.fn()} onSave={vi.fn()} saveLabel="Сохранено" version={4} dirty={false} saving={false} onPhotoBusy={vi.fn()} onPhotoChange={vi.fn()} />;
  }
  render(<Harness />);
  fireEvent.click(screen.getByLabelText("Изменить: Описание события Музей"));
  const description = screen.getByLabelText("Описание события Музей");
  expect(description).toHaveValue("Рабочее описание");
  fireEvent.change(description, { target: { value: "" } });
  expect(changed.mock.lastCall?.[0].items[0]).toMatchObject({ description: "Рабочее описание", client_description: "" });
  expect(screen.getByText("Задано пустое значение")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Использовать исходное" }));
  expect(changed.mock.lastCall?.[0].items[0]).toMatchObject({ description: "Рабочее описание", client_description: null });
  expect(description).toHaveValue("Рабочее описание");
});

test("preview viewport changes do not modify the draft", () => {
  const changed = vi.fn();
  render(<ClientView trip={{ ...newTrip(), days: [], items: [], rates: [] }} tripId="trip" onChange={changed} onBack={vi.fn()} onSave={vi.fn()} saveLabel="Сохранено" version={7} dirty saving={false} onPhotoBusy={vi.fn()} onPhotoChange={vi.fn()} />);
  expect(screen.getByTitle("Предпросмотр клиентской программы")).toHaveAttribute("src", expect.stringContaining("expected_version=7"));
  expect(screen.getByText(/Текущие изменения ещё не показаны/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Телефон" }));
  expect(screen.getByTitle("Предпросмотр клиентской программы")).toHaveAttribute("data-viewport", "phone");
  expect(changed).not.toHaveBeenCalled();
});

test("an empty client title stays editable and blocks publication until restored", () => {
  const day = { ...emptyDay("2028-02-29"), title: "Париж" };
  const invalid = vi.fn();
  function Harness() {
    const [trip, setTrip] = useState<TripInput>({ ...newTrip(), days: [day], items: [], rates: [] });
    return <ClientView trip={trip} tripId="trip" onChange={setTrip} onBack={vi.fn()} onSave={vi.fn()} saveLabel="Сохранено" version={4} dirty={false} saving={false} onPhotoBusy={vi.fn()} onPhotoChange={vi.fn()} onInvalidChange={invalid} />;
  }
  render(<Harness />);
  fireEvent.click(screen.getByLabelText("Изменить: Название дня 1"));
  const title = screen.getByLabelText("Название дня 1");
  fireEvent.change(title, { target: { value: "" } });
  expect(title).toHaveValue("");
  expect(invalid).toHaveBeenLastCalledWith(true);
  expect(screen.getByRole("button", { name: "Сохранить" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Использовать исходное" }));
  expect(title).toHaveValue("Париж");
  expect(invalid).toHaveBeenLastCalledWith(false);
});

test("client notes allow the API limit for the trip, day and event", () => {
  const day = { ...emptyDay("2028-02-29"), title: "Париж" };
  const item = { ...newItem("excursion", day, "RUB", day.date), title: "Музей" };
  const changed = vi.fn();
  function Harness() {
    const [trip, setTrip] = useState<TripInput>({ ...newTrip(), days: [day], items: [item], rates: [] });
    return <ClientView trip={trip} tripId="trip" onChange={value => { changed(value); setTrip(value); }} onBack={vi.fn()} onSave={vi.fn()} saveLabel="Сохранено" version={4} dirty={false} saving={false} onPhotoBusy={vi.fn()} onPhotoChange={vi.fn()} />;
  }
  render(<Harness />);
  for (const label of ["Вступление", "Описание дня 1", "Важная информация Музей"]) {
    fireEvent.click(screen.getByLabelText(`Изменить: ${label}`));
    const input = screen.getByLabelText(label);
    expect(input).toHaveAttribute("maxLength", "10000");
    fireEvent.change(input, { target: { value: "а".repeat(9000) } });
    expect(input).toHaveValue("а".repeat(9000));
  }
  const trip = changed.mock.lastCall?.[0] as TripInput;
  expect(trip.client_note).toHaveLength(9000);
  expect(trip.days[0].client_note).toHaveLength(9000);
  expect(trip.items[0].client_note).toHaveLength(9000);
});
