import { useState } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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
  fireEvent.click(screen.getByRole("button", { name: "Практический план" }));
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

test("preview opens the saved version in a separate tab and modes edit the draft", () => {
  const changed = vi.fn();
  render(<ClientView trip={{ ...newTrip(), days: [], items: [], rates: [] }} tripId="trip" onChange={changed} onBack={vi.fn()} onSave={vi.fn()} saveLabel="Сохранено" version={7} dirty saving={false} onPhotoBusy={vi.fn()} onPhotoChange={vi.fn()} />);
  expect(screen.queryByTitle("Предпросмотр клиентской программы")).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: /предпросмотр/i })).toHaveAttribute("target", "_blank");
  expect(screen.getByRole("link", { name: /предпросмотр/i })).toHaveAttribute("href", expect.stringContaining("expected_version=7"));
  fireEvent.click(screen.getByRole("button", { name: "Практический план" }));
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
    if (label.startsWith("Важная")) fireEvent.click(screen.getByRole("button", { name: "Практический план" }));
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


test("client event icon palette edits only the selected event", () => {
  const day = emptyDay("2028-02-29");
  const item = { ...newItem("excursion", day, "RUB", day.date), title: "Музей" };
  const trip: TripInput = { ...newTrip(), days: [day], items: [item], rates: [] };
  const changed = vi.fn();
  render(<ClientView trip={trip} tripId="trip" onChange={changed} onBack={vi.fn()} onSave={vi.fn()} saveLabel="Сохранено" version={2} dirty={false} saving={false} onPhotoBusy={vi.fn()} onPhotoChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Практический план" }));
  fireEvent.click(screen.getByLabelText("Изменить иконку: Музей"));
  const palette = screen.getByRole("group", { name: "Иконка события Музей" });
  fireEvent.click(within(palette).getByRole("button", { name: "Фото" }));
  expect(changed.mock.lastCall?.[0].items[0]).toMatchObject({ id: item.id, client_icon: "camera" });
});


test("Escape closes the icon palette and returns focus", () => {
  const day = emptyDay("2028-02-29");
  const item = { ...newItem("excursion", day, "RUB", day.date), title: "Музей" };
  render(<ClientView trip={{ ...newTrip(), days: [day], items: [item], rates: [] }} tripId="trip" onChange={vi.fn()} onBack={vi.fn()} onSave={vi.fn()} saveLabel="Сохранено" version={2} dirty={false} saving={false} onPhotoBusy={vi.fn()} onPhotoChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Практический план" }));
  const trigger = screen.getByLabelText("Изменить иконку: Музей");
  fireEvent.click(trigger);
  const palette = screen.getByRole("group", { name: "Иконка события Музей" });
  fireEvent.keyDown(palette, { key: "Escape" });
  expect(palette).not.toBeVisible();
  expect(trigger).toHaveFocus();
});


test("client editor omits internal notes and prices while keeping the real preview", () => {
  const day = { ...emptyDay("2028-02-29"), internal_note: "Private day text" };
  const item = { ...newItem("excursion", day, "RUB", day.date), title: "Музей", internal_note: "Private item text", unit_price: "12345" };
  const trip = { ...newTrip(), internal_note: "Private trip text", days: [day], items: [item], rates: [] };
  render(<ClientView trip={trip} tripId="trip" onChange={vi.fn()} onBack={vi.fn()} onSave={vi.fn()} saveLabel="Сохранено" version={2} dirty={false} saving={false} onPhotoBusy={vi.fn()} onPhotoChange={vi.fn()} />);
  expect(screen.getByRole("region", { name: "Клиентская редакция" })).not.toHaveTextContent(/Private (day|item|trip) text|12345/);
  expect(screen.getByRole("link", { name: /предпросмотр/i })).toHaveAttribute("href", expect.stringContaining("/trip/preview/trip?expected_version=2"));
});


test("client dates use readable Russian dates including leap day", () => {
  const day = { ...emptyDay("2028-02-29"), title: "Париж" };
  const trip = { ...newTrip(), start_date: "2028-02-28", end_date: "2028-03-01", days: [day], items: [], rates: [] };
  render(<ClientView trip={trip} tripId="trip" onChange={vi.fn()} onBack={vi.fn()} onSave={vi.fn()} saveLabel="Сохранено" version={1} dirty={false} saving={false} onPhotoBusy={vi.fn()} onPhotoChange={vi.fn()} />);
  expect(screen.getByText(/28 февраля.*1 марта 2028/)).toBeVisible();
  expect(screen.getByText("День 01")).toBeVisible();
  expect(screen.getByText("29 февраля 2028 г.")).toBeVisible();
  expect(screen.getByRole("link", { name: "День 1" })).toHaveTextContent("01");
  expect(screen.getByRole("navigation", { name: "Переход к дню" })).toBeVisible();
});

test("intro colour remains available in page settings", () => {
  render(<ClientView trip={{ ...newTrip(), days: [], items: [], rates: [] }} tripId="trip" onChange={vi.fn()} onBack={vi.fn()} onSave={vi.fn()} saveLabel="Сохранено" version={1} dirty={false} saving={false} onPhotoBusy={vi.fn()} onPhotoChange={vi.fn()} />);
  fireEvent.click(screen.getByText("Настройки страницы", { selector: "summary" }));
  expect(screen.getByRole("combobox", { name: "Цвет вступления" })).toBeVisible();
});

test("overview displays derived geography and practical plan displays hotel dates", () => {
  const day = { ...emptyDay("2028-02-29"), country: "Франция", city: "Париж" };
  const hotel = { ...newItem("hotel", day, "RUB", day.date), title: "Отель", check_in: "2028-02-29", check_out: "2028-03-02", check_in_time: "14:00", check_out_time: "11:00" };
  render(<ClientView trip={{ ...newTrip(), days: [day], items: [hotel], rates: [] }} tripId="trip" onChange={vi.fn()} onBack={vi.fn()} onSave={vi.fn()} saveLabel="Сохранено" version={1} dirty={false} saving={false} onPhotoBusy={vi.fn()} onPhotoChange={vi.fn()} />);
  expect(screen.getByText("Париж")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Практический план" }));
  expect(screen.getByText(/Заезд 29 февраля.*14:00/)).toBeVisible();
  expect(screen.getByText(/Выезд 2 марта.*11:00/)).toBeVisible();
});

test("practical arrivals and resources only show links marked for publication", () => {
  const first = emptyDay("2028-02-28");
  const second = emptyDay("2028-02-29");
  const flight = { ...newItem("flight", first, "RUB", first.date), title: "Рейс", end_day_id: second.id, end_time: "07:30", external_url: "https://example.test/ticket", publish_external_url: true };
  const privateItem = { ...newItem("activity", first, "RUB", first.date), external_url: "https://example.test/private", publish_external_url: false };
  render(<ClientView trip={{ ...newTrip(), days: [first, second], items: [flight, privateItem], rates: [] }} tripId="trip" onChange={vi.fn()} onBack={vi.fn()} onSave={vi.fn()} saveLabel="Сохранено" version={1} dirty={false} saving={false} onPhotoBusy={vi.fn()} onPhotoChange={vi.fn()} />);
  expect(screen.getByRole("link", { name: /Рейс ↗/ })).toHaveAttribute("href", "https://example.test/ticket");
  expect(screen.queryByRole("link", { name: /private/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Практический план" }));
  expect(screen.getByText("Прибытие: Рейс")).toBeVisible();
  expect(screen.getByText("07:30")).toBeVisible();
});
