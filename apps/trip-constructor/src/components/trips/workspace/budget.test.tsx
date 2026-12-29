import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Budget, ConfirmedBudget, QuickCostForm } from "./budget";
import type { TripDocument } from "@/lib/contracts";
import { calculateTrip } from "@/lib/pricing";
import { emptyDay, newItem, newTrip } from "@/lib/trip-ui";

afterEach(cleanup);
test("confirmed version displays server totals and breakdown independently of the draft", () => {
  const day = emptyDay("2026-10-01");
  const item = { ...newItem("transfer", day, "RUB", day.date), title: "Трансфер", unit_price: "100", calculation_mode: "fixed" as const };
  const trip = { ...newTrip(), start_date: day.date, end_date: day.date, days: [day], items: [item], rates: [], pricing_percent: "20" };
  const calculation = calculateTrip(trip);
  const document = { ...trip, id: "trip", version: 7, created_at: "", updated_at: "", created_by: "user", calculation, items: [{ ...item, ...calculation.items[0] }] } as TripDocument;
  render(<ConfirmedBudget document={document} />);
  expect(screen.getByText("Подтверждённый расчёт версии 7")).toBeVisible();
  expect(screen.getByText("Цена продажи группы").nextSibling).toHaveTextContent("120,00");
  expect(screen.getByText("Прибыль").nextSibling).toHaveTextContent("20,00");
  expect(screen.getByText("Фактическая маржинальность").nextSibling).toHaveTextContent("16.6667 %");
  expect(screen.getAllByText("Трансфер")).toHaveLength(2);
  expect(screen.getAllByText("Трансфер")[1].nextSibling).toHaveTextContent("100,00");
});
test("budget identifies pending and excluded items and opens their sources or price editor", async () => {
  const day = emptyDay("2026-10-01"), user = userEvent.setup(), open = vi.fn(), edit = vi.fn();
  const item = { ...newItem("transfer", day, "RUB", day.date), title: "Трансфер", unit_price: "100", price_pending: true, included: false };
  const trip = { ...newTrip(), start_date: day.date, end_date: day.date, days: [day], items: [item], rates: [] };
  render(<Budget trip={trip} calculation={calculateTrip(trip)} version={3} provisional onChange={() => {}} onRates={() => {}} onOpenItem={open} onEditCost={edit} />);
  expect(screen.getByText(/Предварительный расчёт/)).toHaveTextContent("версия 3");
  expect(within(screen.getByRole("region", { name: "Цены уточняются" })).getByText(/Цена уточняется/)).toBeVisible();
  await user.click(within(screen.getByRole("region", { name: "Цены уточняются" })).getByRole("button", { name: /Трансфер/ }));
  expect(open).toHaveBeenCalledWith(item.id);
  await user.click(screen.getByRole("button", { name: "Изменить цену" }));
  expect(edit).toHaveBeenCalledWith(item);
});
test("quick price edit retains pending status and preserves the estimate", async () => {
  const day = emptyDay("2026-10-01"), user = userEvent.setup(), save = vi.fn();
  const item = { ...newItem("transfer", day, "RUB", day.date), unit_price: "100", price_pending: true, included: false };
  const trip = { ...newTrip(), start_date: day.date, end_date: day.date, days: [day], items: [item], rates: [] };
  render(<QuickCostForm initial={item} trip={trip} onSave={save} onCancel={() => {}} onDirtyChange={() => {}} />);
  const price = screen.getByLabelText("Цена за единицу");
  await user.clear(price); await user.type(price, "250");
  await user.click(screen.getByRole("button", { name: "Применить стоимость" }));
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ unit_price: "250", price_pending: true, included: false }), undefined);
});
test("switching a hotel to per-person nightly pricing uses the actual nights", async () => {
  const days = ["2026-10-01", "2026-10-02", "2026-10-03"].map(emptyDay);
  const item = { ...newItem("hotel", days[0], "RUB", days[0].date), check_in: "2026-10-01", check_out: "2026-10-04", duration_days: 1, calculation_mode: "hotel" as const, capacity: 2, unit_price: "100" };
  const trip = { ...newTrip(), start_date: days[0].date, end_date: days[2].date, days, items: [item], rates: [] };
  const save = vi.fn(), user = userEvent.setup();
  render(<QuickCostForm initial={item} trip={trip} onSave={save} onCancel={() => {}} onDirtyChange={() => {}} />);
  await user.click(screen.getByRole("combobox", { name: "Правило расчёта" }));
  await user.click(screen.getByRole("option", { name: "За человека за ночь" }));
  expect(screen.getByText("600,00 RUB")).toBeVisible();
  await user.clear(screen.getByLabelText("Выезд"));
  await user.type(screen.getByLabelText("Выезд"), "2026-10-03");
  expect(screen.getByText("400,00 RUB")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Применить стоимость" }));
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ calculation_mode: "per_person_per_day", duration_days: 2 }), undefined);
});


test("budget highlights pending prices and preserves authoritative group totals", async () => {
  const day = emptyDay("2026-10-01"), open = vi.fn();
  const paid = { ...newItem("hotel", day, "RUB", day.date), title: "Отель", unit_price: "200", calculation_mode: "fixed" as const };
  const pending = { ...newItem("activity", day, "RUB", day.date), title: "Прогулка", price_pending: true, included: false };
  const trip = { ...newTrip(), start_date: day.date, end_date: day.date, days: [day], items: [paid, pending], rates: [] };
  render(<Budget trip={trip} calculation={calculateTrip(trip)} version={3} provisional={false} onChange={vi.fn()} onRates={vi.fn()} onOpenItem={open} onEditCost={vi.fn()} />);
  expect(screen.getByRole("heading", { name: /Цены уточняются/ })).toHaveTextContent("1");
  const panel = screen.getByRole("region", { name: "Цены уточняются" });
  await userEvent.click(within(panel).getByRole("button", { name: /Прогулка/ }));
  expect(open).toHaveBeenCalledWith(pending.id);
  expect(screen.getByRole("progressbar", { name: "Проживание" })).toHaveValue(100);
});


test("sales and profit remain available alongside the cost summary", async () => {
  const day = emptyDay("2026-10-01");
  const item = { ...newItem("transfer", day, "RUB", day.date), unit_price: "100", calculation_mode: "fixed" as const };
  const trip = { ...newTrip(), start_date: day.date, end_date: day.date, days: [day], items: [item], rates: [], pricing_percent: "20" };
  render(<Budget trip={trip} calculation={calculateTrip(trip)} version={1} provisional={false} onChange={vi.fn()} onRates={vi.fn()} onOpenItem={vi.fn()} onEditCost={vi.fn()} />);
  await userEvent.click(screen.getByText("Цена продажи и прибыль"));
  expect(screen.getByText("Цена продажи группы").nextSibling).toHaveTextContent("120,00");
  expect(screen.getByText("Прибыль").nextSibling).toHaveTextContent("20,00");
});
