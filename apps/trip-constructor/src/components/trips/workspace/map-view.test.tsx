import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { emptyDay, newItem, newTrip } from "@/lib/trip-ui";
import { MapView } from "./map-view";

vi.mock("../day-route-map", () => ({ DayRouteMap: ({ dayId }: { dayId: string }) => <div>{(["start", "end"] as const).map(side => <div key={side} id={`day-route-boundary-${dayId}-${side}`}><input aria-label={side} /></div>)}</div> }));
afterEach(cleanup);

test("switches the shared day and opens an event without coordinates", () => {
  const first = emptyDay("2028-02-01"), second = emptyDay("2028-02-02");
  const item = { ...newItem("activity", first, "RUB", first.date), title: "Прогулка", start_time: "10:00" };
  const trip = { ...newTrip(), start_date: first.date, end_date: second.date, days: [first, second], items: [item], rates: [] };
  const onDayChange = vi.fn(), onOpenItem = vi.fn(), onSelectItem = vi.fn();
  render(<MapView trip={trip} dayId={first.id} onChange={vi.fn()} onDayChange={onDayChange} onOpenItem={onOpenItem} onSelectItem={onSelectItem} selectedItemId={item.id} />);
  fireEvent.change(screen.getByLabelText("День"), { target: { value: second.id } });
  expect(onDayChange).toHaveBeenCalledWith(second.id);
  const list = screen.getByRole("list", { name: "Места дня" });
  expect(within(list).getAllByText("Нет координат").length).toBeGreaterThan(0);
  const eventRow = within(list).getByText("Прогулка").closest("li")!;
  fireEvent.click(within(eventRow).getByRole("button", { name: "Указать место" }));
  expect(onOpenItem).toHaveBeenCalledWith(item.id);
  expect(within(list).getByRole("button", { name: "Выбрать" })).toHaveAttribute("aria-pressed", "true");
});

test("missing day boundaries focus their corresponding controls", () => {
  const day = emptyDay("2028-02-01");
  const trip = { ...newTrip(), start_date: day.date, end_date: day.date, days: [day], items: [], rates: [] };
  render(<MapView trip={trip} dayId={day.id} onChange={vi.fn()} onDayChange={vi.fn()} />);
  const list = screen.getByRole("list", { name: "Места дня" });
  for (const [label, side] of [["Начало дня", "start"], ["Конец дня", "end"]] as const) {
    const row = within(list).getByText(label).closest("li")!;
    fireEvent.click(within(row).getByRole("button", { name: "Указать место" }));
    expect(screen.getByRole("textbox", { name: side })).toHaveFocus();
  }
});
