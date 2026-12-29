import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { calculateTrip } from "@/lib/pricing";
import { emptyDay, newItem, newTrip } from "@/lib/trip-ui";
import { DayView } from "./day-view";

test("overlaps remain visible and free time is offered only after the last overlapping event ends", () => {
  const day = emptyDay("2028-02-29");
  const base = newItem("other", day, "RUB", day.date);
  const trip = {
    ...newTrip(), base_currency: "RUB", start_date: day.date, end_date: day.date, days: [day], rates: [],
    items: [
      { ...base, title: "Утренняя прогулка", start_time: "08:00", end_time: "09:00", unit_price: "40" },
      { ...base, id: crypto.randomUUID(), title: "Экскурсия", start_time: "08:30", end_time: "10:00", unit_price: "60" },
      { ...base, id: crypto.randomUUID(), title: "Следующая остановка", start_time: "11:00", end_time: "12:00", unit_price: "100" },
    ],
  };
  const onFreeTime = vi.fn();
  render(<DayView trip={trip} dayId={day.id} calculation={calculateTrip(trip)} selectedItemId={null}
    onOpen={vi.fn()} onFreeTime={onFreeTime} onReorder={vi.fn()} onDetails={vi.fn()} />);
  expect(screen.getByText(/пересекаются по времени/)).toBeVisible();
  expect(screen.getByText("10:00–11:00 · свободный промежуток")).toBeVisible();
  expect(onFreeTime).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Добавить свободное время" }));
  expect(onFreeTime).toHaveBeenCalledExactlyOnceWith("10:00", "11:00");
  expect(trip.items).toHaveLength(3);
});


test("day header creates an event using the workspace action", () => {
  const day = emptyDay("2028-02-29");
  const trip = { ...newTrip(), start_date: day.date, end_date: day.date, days: [day], items: [], rates: [] };
  const add = vi.fn();
  render(<DayView trip={trip} dayId={day.id} selectedItemId={null} onOpen={vi.fn()} onFreeTime={vi.fn()}
    onReorder={vi.fn()} onDetails={vi.fn()} onAddEvent={add} />);
  fireEvent.click(screen.getByRole("button", { name: "Добавить событие" }));
  expect(add).toHaveBeenCalledOnce();
});
