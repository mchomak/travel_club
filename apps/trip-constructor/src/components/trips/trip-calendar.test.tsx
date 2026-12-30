import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DayInput, ItemInput } from "@/lib/contracts";
import { TripCalendar } from "./trip-calendar";
import { calculateTrip } from "@/lib/pricing";
import { emptyDay, newItem, newTrip } from "@/lib/trip-ui";

afterEach(cleanup);

test("workspace calendar saves the selected scale separately for each preference key", async () => {
  const days = Array.from({ length: 8 }, (_, index) => emptyDay(`2026-10-0${index + 1}`));
  const user = userEvent.setup();
  const firstKey = "calendar-test:user-a:trip-a", secondKey = "calendar-test:user-b:trip-a";
  localStorage.removeItem(firstKey); localStorage.removeItem(secondKey);
  const props = { days, items: [], onOpenItem: vi.fn() };
  const first = render(<TripCalendar {...props} preferenceKey={firstKey} />);
  await user.click(screen.getByRole("combobox", { name: "Масштаб календаря" }));
  await user.click(screen.getByRole("option", { name: "1 день" }));
  expect(first.container.querySelectorAll(".trip-calendar-day")).toHaveLength(1);
  await user.click(screen.getByRole("combobox", { name: "Масштаб календаря" }));
  await user.click(screen.getByRole("option", { name: "Неделя" }));
  expect(first.container.querySelectorAll(".trip-calendar-day")).toHaveLength(7);
  expect(first.container.querySelector(".trip-calendar-scroll")).toHaveStyle({ overflowX: "auto" });
  await user.click(screen.getByRole("combobox", { name: "Масштаб календаря" }));
  await user.click(screen.getByRole("option", { name: "3 дня" }));
  expect(first.container.querySelectorAll(".trip-calendar-day")).toHaveLength(3);
  first.unmount();
  const second = render(<TripCalendar {...props} preferenceKey={secondKey} />);
  expect(screen.getByRole("combobox", { name: "Масштаб календаря" })).toHaveTextContent("Неделя");
  second.unmount();
  const restored = render(<TripCalendar {...props} preferenceKey={firstKey} />);
  expect(screen.getByRole("combobox", { name: "Масштаб календаря" })).toHaveTextContent("3 дня");
  expect(restored.container.querySelectorAll(".trip-calendar-day")).toHaveLength(3);
  localStorage.removeItem(firstKey); localStorage.removeItem(secondKey);
});

test("whole-trip scale shows compact partial weeks and date jump keeps the selected day in view", async () => {
  const days = Array.from({ length: 9 }, (_, index) => emptyDay(`2026-10-${String(index + 1).padStart(2, "0")}`));
  const select = vi.fn();
  const user = userEvent.setup();
  const key = "calendar-test:whole-trip";
  localStorage.removeItem(key);
  render(<TripCalendar days={days} items={[]} onOpenItem={vi.fn()} onSelectDate={select} selectedDayId={days[2].id} preferenceKey={key} />);

  await user.click(screen.getByRole("combobox", { name: "Масштаб календаря" }));
  await user.click(screen.getByRole("option", { name: "Вся поездка" }));
  expect(screen.getByRole("region", { name: "Обзор поездки" })).toBeVisible();
  expect(screen.getAllByRole("region", { name: /Неделя/ })).toHaveLength(2);
  expect(screen.getAllByRole("button", { name: /окт/ })).toHaveLength(9);
  expect(screen.getByRole("button", { name: /3 окт/ })).toHaveAttribute("aria-current", "date");

  await user.click(screen.getByRole("button", { name: /9 окт/ }));
  expect(select).toHaveBeenCalledWith(days[8].id);
  expect(screen.getByRole("button", { name: /3 окт/ })).toHaveAttribute("aria-current", "date");

  await user.click(screen.getByLabelText("Настройки календаря"));
  fireEvent.change(screen.getByLabelText("Перейти к дате"), { target: { value: days[4].date } });
  expect(select).toHaveBeenLastCalledWith(days[4].id);
  expect(localStorage.getItem(key)).toBe("trip");
  localStorage.removeItem(key);
});

test("calendar pages follow available width without losing selection or touch editing", async () => {
  let resize: ResizeObserverCallback = () => {};
  class Observer {
    constructor(callback: ResizeObserverCallback) { resize = callback; }
    observe() {} disconnect() {}
  }
  vi.stubGlobal("ResizeObserver", Observer);
  try {
    const days = Array.from({ length: 8 }, (_, index) => emptyDay(`2026-10-0${index + 1}`));
    const select = vi.fn();
    const item = { ...newItem("activity", days[0], "RUB", days[0].date), title: "Прогулка", start_time: "09:00", end_time: "10:00" };
    const { container } = render(<TripCalendar days={days} items={[item]} selectedDayId={days[2].id} onSelectDate={select} onCreateRange={vi.fn()} onOpenItem={vi.fn()} />);
    const setWidth = (width: number) => act(() => resize([{ contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver));
    setWidth(1500);
    expect(container.querySelectorAll(".trip-calendar-day")).toHaveLength(7);
    setWidth(800);
    expect(screen.getByText(/Дни 1–4 из 8/)).toBeVisible();
    expect(container.querySelectorAll(".trip-calendar-day")).toHaveLength(4);
    expect(container.querySelector(".trip-calendar-scroll")).toHaveStyle({ overflowX: "hidden" });
    const day = container.querySelector(".trip-calendar-day")!;
    fireEvent.pointerDown(day, { pointerId: 1, pointerType: "touch", clientX: 100, clientY: 100 });
    fireEvent.pointerMove(day, { pointerId: 1, pointerType: "touch", clientX: 10, clientY: 300 });
    fireEvent.pointerUp(day, { pointerId: 1, pointerType: "touch" });
    expect(screen.getByText(/Дни 1–4 из 8/)).toBeVisible();
    expect(screen.getByRole("button", { name: /Прогулка/ })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Следующие дни" }));
    expect(screen.getByText(/Дни 5–8 из 8/)).toBeVisible();
    expect(select).not.toHaveBeenCalled();
    setWidth(420);
    expect(screen.getByText(/Дни 5–6 из 8/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Предыдущие дни" }));
    expect(container.querySelector('[aria-current="date"]')).toBeTruthy();
    setWidth(1500);
    expect(container.querySelectorAll(".trip-calendar-day")).toHaveLength(6);
    expect(screen.getByText(/Дни 3–8 из 8/)).toBeVisible();
  } finally { vi.unstubAllGlobals(); }
});

test("calendar day prices use allocation for stays, multi-day items and general costs", () => {
  const days = ["2026-10-01", "2026-10-02", "2026-10-03"].map(emptyDay);
  const hotel = { ...newItem("hotel", days[0], "RUB", days[0].date), check_in: days[0].date, check_out: days[2].date, unit_price: "100", rooms_override: 1 };
  const rental = { ...newItem("rental", days[0], "RUB", days[0].date), calculation_mode: "per_day" as const, duration_days: 3, unit_price: "10" };
  const general = { ...newItem("other", null, "RUB", days[0].date), unit_price: "7", calculation_mode: "fixed" as const, day_id: null };
  const trip = { ...newTrip(), start_date: days[0].date, end_date: days[2].date, days, items: [hotel, rental, general], rates: [] };
  const calculation = calculateTrip(trip);
  expect(calculation.days.map(day => day.total)).toEqual(["110.00", "110.00", "10.00"]);
  expect(calculation.general_total).toBe("7.00"); expect(calculation.cost_total).toBe("237.00");
  render(<TripCalendar days={days} items={trip.items} calculation={calculation} baseCurrency="RUB" onOpenItem={vi.fn()} />);
  expect(screen.getAllByText("110,00 RUB")).toHaveLength(2);
  expect(screen.getByText("10,00 RUB")).toBeVisible();
});

test("single-day viewport keeps overnight source days for editing, selection, creation and dragging", () => {
  const days = ["2026-10-01", "2026-10-02", "2026-10-03"].map((date, index) => ({ id: `day-${index}`, date })) as DayInput[];
  const flight = { id: "night", day_id: "day-0", end_day_id: "day-1", type: "flight", title: "Ночной рейс", start_time: "22:00", end_time: "02:00" } as ItemInput;
  const open = vi.fn(), select = vi.fn(), move = vi.fn(), create = vi.fn();
  render(<TripCalendar days={days} items={[flight]} visibleDayId="day-1" title="Календарь дня" accessibleLabel="Расписание выбранного дня" selectedItemId="night" onSelectItem={select} onOpenItem={open} onMoveItem={move} onCreateRange={create} />);
  expect(screen.getByRole("region", { name: "Расписание выбранного дня" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "Календарь дня" })).toBeVisible();
  expect(document.querySelectorAll(".trip-calendar-day")).toHaveLength(1);
  const arrival = screen.getByRole("button", { name: /Открыть перелёт Ночной рейс.*2026-10-02.*00:00 — 02:00/ });
  expect(arrival).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(arrival);
  expect(open).toHaveBeenCalledWith("night"); expect(select).toHaveBeenCalledWith("night");
  positionDays();
  fireEvent.pointerDown(arrival, { pointerId: 70, pointerType: "mouse", button: 0, clientX: 100, clientY: 108 });
  fireEvent.pointerUp(arrival, { pointerId: 70, pointerType: "mouse", clientX: 100, clientY: 204 });
  expect(move).toHaveBeenCalledWith("night", "day-0", "23:00", "03:00", "day-1");
  const cell = document.querySelector<HTMLElement>(".trip-calendar-day")!;
  fireEvent.pointerDown(cell, { pointerId: 71, pointerType: "mouse", button: 0, clientX: 100, clientY: 100 + 12 * 96 });
  fireEvent.pointerUp(cell, { pointerId: 71, pointerType: "mouse", clientX: 100, clientY: 100 + 12 * 96 });
  expect(create).toHaveBeenCalledWith("day-1", "12:00", "13:00");
});

test("westbound endpoint markers state departure and arrival without inventing a short flight duration", () => {
  const day = { id: "day-0", date: "2026-10-01" } as DayInput;
  const item = { id: "west", day_id: day.id, end_day_id: null, type: "flight", title: "На запад", start_time: "12:00", end_time: "10:00", departure_utc_offset_minutes: 180, arrival_utc_offset_minutes: -240 } as ItemInput;
  render(<TripCalendar days={[day]} items={[item]} onOpenItem={vi.fn()} />);
  expect(screen.getByRole("button", { name: /На запад.*Отправление 12:00/ })).toBeVisible();
  expect(screen.getByRole("button", { name: /На запад.*Прибытие 10:00/ })).toBeVisible();
});

function positionDays() {
  document.querySelectorAll<HTMLElement>(".trip-calendar-day").forEach((day, index) => {
    vi.spyOn(day, "getBoundingClientRect").mockReturnValue({ left: 48 + index * 200, right: 248 + index * 200, top: 100, bottom: 2404, width: 200, height: 2304 } as DOMRect);
  });
}

test("mouse drag selects a quarter-hour range and a touch tap creates an hour", () => {
  const day = { id: "day-0", date: "2026-10-01" } as DayInput;
  const create = vi.fn();
  render(<TripCalendar days={[day]} items={[]} onOpenItem={vi.fn()} onCreateRange={create} />);
  positionDays();
  const cell = document.querySelector<HTMLElement>(".trip-calendar-day")!;
  fireEvent.pointerDown(cell, { pointerId: 1, pointerType: "mouse", button: 0, clientX: 100, clientY: 100 + 9 * 96 + 8 });
  fireEvent.pointerMove(cell, { pointerId: 1, pointerType: "mouse", clientX: 100, clientY: 100 + 10 * 96 + 8 });
  expect(screen.getByRole("status", { name: /Выбран интервал/ })).toBeVisible();
  fireEvent.pointerUp(cell, { pointerId: 1, pointerType: "mouse", clientX: 100, clientY: 100 + 10 * 96 + 8 });
  expect(create).toHaveBeenCalledWith("day-0", "09:00", "10:15");
  fireEvent.pointerDown(cell, { pointerId: 2, pointerType: "touch", button: 0, clientX: 100, clientY: 100 + 12 * 96 });
  fireEvent.pointerUp(cell, { pointerId: 2, pointerType: "touch", clientX: 100, clientY: 100 + 12 * 96 });
  expect(create).toHaveBeenLastCalledWith("day-0", "12:00", "13:00");
});

test("touch drag selects time only in the explicit selection mode", () => {
  vi.useFakeTimers();
  const day = { id: "day-0", date: "2026-10-01" } as DayInput;
  const create = vi.fn();
  render(<TripCalendar days={[day]} items={[]} onOpenItem={vi.fn()} onCreateRange={create} />);
  positionDays();
  const cell = document.querySelector<HTMLElement>(".trip-calendar-day")!;
  fireEvent.pointerDown(cell, { pointerId: 5, pointerType: "touch", button: 0, clientX: 100, clientY: 100 + 9 * 96 });
  fireEvent.pointerMove(cell, { pointerId: 5, pointerType: "touch", clientX: 100, clientY: 100 + 10 * 96 });
  fireEvent.pointerUp(cell, { pointerId: 5, pointerType: "touch", clientX: 100, clientY: 100 + 10 * 96 });
  expect(create).not.toHaveBeenCalled();
  fireEvent.pointerDown(cell, { pointerId: 6, pointerType: "touch", button: 0, clientX: 100, clientY: 100 + 9 * 96 });
  act(() => vi.advanceTimersByTime(400));
  fireEvent.pointerMove(cell, { pointerId: 6, pointerType: "touch", clientX: 100, clientY: 100 + 10 * 96 });
  fireEvent.pointerUp(cell, { pointerId: 6, pointerType: "touch", clientX: 100, clientY: 100 + 10 * 96 });
  expect(create).toHaveBeenCalledWith("day-0", "09:00", "10:15");  vi.useRealTimers();
});

test("dragging a timed event moves it across days, while click still opens it", () => {
  const days = ["2026-10-01", "2026-10-02"].map((date, index) => ({ id: `day-${index}`, date })) as DayInput[];
  const item = { id: "event", day_id: "day-0", end_day_id: null, type: "activity", title: "Прогулка", start_time: "09:00", end_time: "10:00" } as ItemInput;
  const open = vi.fn(), move = vi.fn();
  render(<TripCalendar days={days} items={[item]} onOpenItem={open} onMoveItem={move} />);
  positionDays();
  const button = screen.getByRole("button", { name: /Открыть занятие Прогулка/ });
  fireEvent.click(button);
  expect(open).toHaveBeenCalledWith("event");
  fireEvent.pointerDown(button, { pointerId: 3, pointerType: "mouse", button: 0, clientX: 100, clientY: 100 + 9 * 96 + 8 });
  fireEvent.pointerMove(button, { pointerId: 3, pointerType: "mouse", clientX: 350, clientY: 100 + 11 * 96 + 8 });
  expect(screen.getByRole("status", { name: /Новое положение/ })).toBeVisible();
  fireEvent.pointerUp(button, { pointerId: 3, pointerType: "mouse", clientX: 350, clientY: 100 + 11 * 96 + 8 });
  fireEvent.click(button);
  expect(move).toHaveBeenCalledWith("event", "day-1", "11:00", "12:00", null);
  expect(open).toHaveBeenCalledTimes(1);
});

test("ordinary touch on an event keeps scrolling available and drag requires selection mode", () => {
  vi.useFakeTimers();
  const day = { id: "day-0", date: "2026-10-01" } as DayInput;
  const item = { id: "event", day_id: "day-0", end_day_id: null, type: "activity", title: "Прогулка", start_time: "09:00", end_time: "10:00" } as ItemInput;
  const move = vi.fn(), open = vi.fn();
  render(<TripCalendar days={[day]} items={[item]} onOpenItem={open} onMoveItem={move} />);
  positionDays();
  const button = screen.getByRole("button", { name: /Открыть занятие Прогулка/ });
  expect(button.style.touchAction).toBe("auto");
  fireEvent.pointerDown(button, { pointerId: 10, pointerType: "touch", button: 0, clientX: 100, clientY: 100 + 9 * 96 });
  fireEvent.pointerMove(button, { pointerId: 10, pointerType: "touch", clientX: 100, clientY: 100 + 10 * 96 });
  fireEvent.pointerUp(button, { pointerId: 10, pointerType: "touch", clientX: 100, clientY: 100 + 10 * 96 });
  expect(move).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(open).toHaveBeenCalledWith("event");
  fireEvent.pointerDown(button, { pointerId: 11, pointerType: "touch", button: 0, clientX: 100, clientY: 100 + 9 * 96 });
  act(() => vi.advanceTimersByTime(400));
  fireEvent.pointerMove(button, { pointerId: 11, pointerType: "touch", clientX: 100, clientY: 100 + 10 * 96 });
  fireEvent.pointerUp(button, { pointerId: 11, pointerType: "touch", clientX: 100, clientY: 100 + 10 * 96 });
  expect(move).toHaveBeenCalledWith("event", "day-0", "10:00", "11:00", null);  vi.useRealTimers();
});

test("touch hold activates a move preview while early movement cancels the gesture", () => {
  const day = { id: "day-0", date: "2026-10-01" } as DayInput;
  const item = { id: "held", day_id: day.id, end_day_id: null, type: "activity", title: "Пауза", start_time: "09:00", end_time: "10:00" } as ItemInput;
  const move = vi.fn();
  vi.useFakeTimers();
  try {
    render(<TripCalendar days={[day]} items={[item]} onOpenItem={vi.fn()} onMoveItem={move} />);
    positionDays();
    const button = screen.getByRole("button", { name: /Открыть занятие Пауза/ });
    fireEvent.pointerDown(button, { pointerId: 31, pointerType: "touch", button: 0, clientX: 100, clientY: 100 + 9 * 96 });
    act(() => { vi.advanceTimersByTime(400); });
    fireEvent.pointerMove(button, { pointerId: 31, pointerType: "touch", clientX: 100, clientY: 100 + 10 * 96 });
    expect(screen.getByRole("status", { name: /Новое положение/ })).toBeVisible();
    fireEvent.pointerUp(button, { pointerId: 31, pointerType: "touch", clientX: 100, clientY: 100 + 10 * 96 });
    expect(move).toHaveBeenCalledWith("held", "day-0", "10:00", "11:00", null);

    fireEvent.pointerDown(button, { pointerId: 32, pointerType: "touch", button: 0, clientX: 100, clientY: 100 + 9 * 96 });
    fireEvent.pointerMove(button, { pointerId: 32, pointerType: "touch", clientX: 100, clientY: 100 + 10 * 96 });
    act(() => { vi.advanceTimersByTime(500); });
    fireEvent.pointerUp(button, { pointerId: 32, pointerType: "touch", clientX: 100, clientY: 100 + 10 * 96 });
    expect(move).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

test("simple event duration grip resizes in 15 minute steps through onMoveItem", () => {
  const day = { id: "day-0", date: "2026-10-01" } as DayInput;
  const item = { id: "resize", day_id: day.id, end_day_id: null, type: "activity", title: "Встреча", start_time: "09:00", end_time: "10:00" } as ItemInput;
  const move = vi.fn();
  render(<TripCalendar days={[day]} items={[item]} onOpenItem={vi.fn()} onMoveItem={move} />);
  positionDays();
  const grip = document.querySelector<HTMLElement>('button.trip-calendar-event span[class*="resizeGrip"]')!;
  fireEvent.pointerDown(grip, { pointerId: 41, pointerType: "mouse", button: 0, clientX: 100, clientY: 100 + 10 * 96 });
  fireEvent.pointerMove(grip, { pointerId: 41, pointerType: "mouse", clientX: 100, clientY: 100 + 11 * 96 + 10 });
  expect(screen.getByRole("status", { name: "Новое окончание 11:00" })).toBeVisible();
  fireEvent.pointerUp(grip, { pointerId: 41, pointerType: "mouse", clientX: 100, clientY: 100 + 11 * 96 + 10 });
  expect(move).toHaveBeenCalledWith("resize", "day-0", "09:00", "11:00", null);
});

test("dragging the continuation of an overnight event can move its start past midnight", () => {
  const days = ["2026-10-01", "2026-10-02", "2026-10-03"].map((date, index) => ({ id: `day-${index}`, date })) as DayInput[];
  const flight = { id: "flight", day_id: "day-0", end_day_id: "day-1", type: "flight", title: "Ночной рейс", start_time: "22:00", end_time: "01:00" } as ItemInput;
  const move = vi.fn();
  render(<TripCalendar days={days} items={[flight]} onOpenItem={vi.fn()} onMoveItem={move} />);
  positionDays();
  const continuation = screen.getAllByRole("button", { name: /Открыть перелёт Ночной рейс/ })[1];
  fireEvent.pointerDown(continuation, { pointerId: 7, pointerType: "mouse", button: 0, clientX: 350, clientY: 108 });
  fireEvent.pointerMove(continuation, { pointerId: 7, pointerType: "mouse", clientX: 550, clientY: 100 + 2 * 96 + 8 });
  fireEvent.pointerUp(continuation, { pointerId: 7, pointerType: "mouse", clientX: 550, clientY: 100 + 2 * 96 + 8 });
  expect(move).toHaveBeenCalledWith("flight", "day-2", "00:00", "03:00", null);
});

test("overnight move preview covers both occupied dates", () => {
  const days = ["2026-10-01", "2026-10-02"].map((date, index) => ({ id: `day-${index}`, date })) as DayInput[];
  const flight = { id: "flight", day_id: "day-0", end_day_id: "day-1", type: "flight", title: "Ночной рейс", start_time: "21:00", end_time: "01:00" } as ItemInput;
  render(<TripCalendar days={days} items={[flight]} onOpenItem={vi.fn()} onMoveItem={vi.fn()} />);
  positionDays();
  const first = screen.getAllByRole("button", { name: /Открыть перелёт Ночной рейс/ })[0];
  fireEvent.pointerDown(first, { pointerId: 8, pointerType: "mouse", button: 0, clientX: 100, clientY: 100 + 21 * 96 + 8 });
  fireEvent.pointerMove(first, { pointerId: 8, pointerType: "mouse", clientX: 100, clientY: 100 + 22 * 96 + 8 });
  expect(screen.getAllByRole("status", { name: /Новое положение/ })).toHaveLength(2);
});

test("touch drag moves a hotel band in selection mode, while ordinary touch scrolls", () => {
  vi.useFakeTimers();
  const days = ["2026-10-01", "2026-10-02", "2026-10-03"].map((date, index) => ({ id: `day-${index}`, date })) as DayInput[];
  const hotel = { id: "hotel", day_id: "day-0", type: "hotel", title: "Отель", check_in: days[0].date, check_out: days[1].date } as ItemInput;
  const open = vi.fn(), move = vi.fn();
  render(<TripCalendar days={days} items={[hotel]} onOpenItem={open} onMoveHotel={move} />);
  positionDays();
  const button = screen.getByRole("button", { name: /Открыть отель Отель/ });
  fireEvent.click(button);
  fireEvent.pointerDown(button, { pointerId: 4, pointerType: "touch", button: 0, clientX: 100, clientY: 80 });
  fireEvent.pointerMove(button, { pointerId: 4, pointerType: "touch", clientX: 350, clientY: 80 });
  fireEvent.pointerUp(button, { pointerId: 4, pointerType: "touch", clientX: 350, clientY: 80 });
  expect(move).not.toHaveBeenCalled();
  fireEvent.pointerDown(button, { pointerId: 9, pointerType: "touch", button: 0, clientX: 100, clientY: 80 });
  act(() => vi.advanceTimersByTime(400));
  fireEvent.pointerMove(button, { pointerId: 9, pointerType: "touch", clientX: 350, clientY: 80 });
  expect(screen.getByLabelText(/Новое положение отеля/)).toBeVisible();
  fireEvent.pointerUp(button, { pointerId: 9, pointerType: "touch", clientX: 350, clientY: 80 });
  fireEvent.click(button);
  expect(move).toHaveBeenCalledWith("hotel", "2026-10-02", "2026-10-03", "day-1");
  expect(open).toHaveBeenCalledTimes(1);  vi.useRealTimers();
});

test("day heading totals unique visible event prices, including excluded and overnight items", () => {
  const days = ["2026-10-01", "2026-10-02"].map((date, index) => ({ id: `day-${index}`, date })) as DayInput[];
  const flight = { id: "flight", day_id: "day-0", end_day_id: "day-1", type: "flight", title: "Рейс", start_time: "22:00", end_time: "01:00", included: false } as ItemInput;
  const hotel = { id: "hotel", type: "hotel", title: "Отель", check_in: days[0].date, check_out: "2026-10-03" } as ItemInput;
  const calculation = { items: [{ id: "flight", normalized_amount: "120.00" }, { id: "hotel", normalized_amount: "80.00" }], days: days.map(day => ({ day_id: day.id, total: "40.00" })) } as import("@/lib/contracts").Calculation;
  render(<TripCalendar days={days} items={[flight, hotel]} calculation={calculation} baseCurrency="RUB" onOpenItem={vi.fn()} />);
  expect(screen.getAllByText("2 события")).toHaveLength(2);
  expect(screen.getAllByText(/40,00/)).toHaveLength(2);
  expect(screen.getAllByText("Стоимость событий")).toHaveLength(2);
  expect(screen.queryAllByLabelText("Как считается стоимость событий")).toHaveLength(0);
  expect(screen.queryByText(/Многодневное событие видно/)).toBeNull();
});

test("airport blocks open their own settings without adding events or price", async () => {
  const days = ["2026-10-01", "2026-10-02"].map((date, index) => ({ id: `day-${index}`, date })) as DayInput[];
  const flight = { id: "flight", day_id: days[0].id, end_day_id: days[1].id, type: "flight", title: "Рейс", start_time: "22:00", end_time: "01:00" } as ItemInput;
  const openItem = vi.fn(), openAirport = vi.fn();
  const calculation = { items: [{ id: "flight", normalized_amount: "120.00" }], days: days.map((day, index) => ({ day_id: day.id, total: index === 0 ? "120.00" : "0.00" })) } as import("@/lib/contracts").Calculation;
  render(<TripCalendar days={days} items={[flight]} calculation={calculation} baseCurrency="RUB" onOpenItem={openItem} onOpenAirport={openAirport} />);
  expect(screen.getAllByText("1 событие")).toHaveLength(2);
  expect(screen.getAllByText(/120,00/)).toHaveLength(1);
  expect(screen.getByText("0,00 RUB")).toBeVisible();
  await userEvent.setup().click(screen.getByRole("button", { name: /Настроить приезд в аэропорт/ }));
  expect(openAirport).toHaveBeenCalledWith("flight", "before");
  expect(openItem).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: /Настроить выход из аэропорта/ })).toHaveTextContent("01:00–02:00");
});

test("day edit is an accessible icon beside the date and does not select the day", async () => {
  const day = { id: "day-1", date: "2026-10-01" } as DayInput;
  const edit = vi.fn();
  const select = vi.fn();
  const user = userEvent.setup();
  render(<TripCalendar days={[day]} items={[]} onOpenItem={vi.fn()} onEditDay={edit} onSelectDate={select} />);

  const editButton = screen.getByRole("button", { name: /Изменить день/ });
  expect(editButton).toHaveClass("trip-calendar-day-edit");
  expect(editButton.querySelector("svg")).not.toBeNull();
  expect(editButton).toHaveStyle({ minWidth: "44px", minHeight: "44px" });
  await user.click(editButton);
  expect(edit).toHaveBeenCalledWith("day-1");
  expect(select).not.toHaveBeenCalled();

  await user.click(document.querySelector<HTMLButtonElement>(".trip-calendar-day-heading")!);
  expect(select).toHaveBeenCalledWith("day-1");
});

test("calendar time grid grows on tall windows while retaining full-day scrolling", () => {
  const day = { id: "day-1", date: "2026-10-01" } as DayInput;
  const { container } = render(<TripCalendar days={[day]} items={[]} onOpenItem={vi.fn()} />);
  const scroll = container.querySelector<HTMLElement>(".trip-calendar-scroll")!;

  expect(scroll.style.maxHeight).toBe("90vh");
  expect(scroll.style.minHeight).toBe("740px");
  expect(container.querySelectorAll(".trip-calendar-hours > span")).toHaveLength(24);
});

test("day heading does not present a false zero when an event price is unavailable", () => {
  const days = ["2026-10-01", "2026-10-02"].map((date, index) => ({ id: `day-${index}`, date })) as DayInput[];
  const event = { id: "event", day_id: days[0].id, type: "activity", title: "Прогулка", start_time: "09:00", end_time: "10:00" } as ItemInput;
  render(<TripCalendar days={days} items={[event]} calculation={null} baseCurrency="RUB" onOpenItem={vi.fn()} />);
  const headings = document.querySelectorAll(".trip-calendar-dates > div");
  expect(headings[0]).toHaveTextContent("1 событиеСтоимость событий—");
  expect(headings[1]).toHaveTextContent("0 событийСтоимость событий—");
});

test("day heading is only actionable when date selection is available", async () => {
  const day = { id: "day-1", date: "2026-10-01", status: "День вылета" } as DayInput;
  const { rerender } = render(<TripCalendar days={[day]} items={[]} onOpenItem={vi.fn()} />);
  expect(screen.queryByRole("button", { name: /1 окт/ })).toBeNull();
  const select = vi.fn();
  rerender(<TripCalendar days={[day]} items={[]} onOpenItem={vi.fn()} onSelectDate={select} />);
  const heading = screen.getByRole("button", { name: /1 окт/ });
  heading.focus();
  await userEvent.setup().keyboard("{Enter}");
  expect(select).toHaveBeenCalledWith("day-1");
  await userEvent.setup().click(heading);
  expect(select).toHaveBeenCalledTimes(2);
});

test("calendar buttons open both overnight segments and navigate to later dates", async () => {
  const dates = Array.from({ length: 8 }, (_, index) => `2026-10-${String(index + 1).padStart(2, "0")}`);
  const days = dates.map((date, index) => ({ id: `day-${index}`, date })) as DayInput[];
  const flight = { id: "flight", day_id: days[0].id, end_day_id: days[1].id, type: "flight", title: "Ночной рейс", start_time: "22:00", end_time: "01:00" } as ItemInput;
  const hotel = { id: "hotel", type: "hotel", title: "Отель у моря", check_in: dates[0], check_out: dates[2], check_in_time: "15:00", check_out_time: "11:00" } as ItemInput;
  const open = vi.fn();
  const user = userEvent.setup();
  render(<TripCalendar days={days} items={[flight, hotel]} onOpenItem={open} />);
  const segments = screen.getAllByRole("button", { name: /Открыть перелёт Ночной рейс/ });
  expect(segments).toHaveLength(2);
  await user.click(segments[0]);
  await user.click(segments[1]);
  expect(open.mock.calls).toEqual([["flight"], ["flight"]]);
  await user.click(screen.getByRole("button", { name: /Открыть отель Отель у моря, 2026-10-01/ }));
  await user.click(screen.getByRole("button", { name: /Открыть отель Отель у моря: заезд/ }));
  await user.click(screen.getByRole("button", { name: /Открыть отель Отель у моря: выезд/ }));
  expect(open.mock.calls).toEqual([["flight"], ["flight"], ["hotel"], ["hotel"], ["hotel"]]);
  await user.click(screen.getByRole("button", { name: "Следующие дни" }));
  expect(screen.getByText(/8 окт/, { selector: ".trip-calendar-day-heading strong" })).toBeVisible();
  expect(screen.queryByRole("button", { name: /Открыть перелёт Ночной рейс/ })).toBeNull();
});


test("short and touching events follow their time positions without parallel lanes", () => {
  const day = { id: "day-0", date: "2026-10-01" } as DayInput;
  const items = [
    { id: "a", day_id: day.id, type: "activity", title: "Museum", start_time: "05:00", end_time: "05:06" },
    { id: "b", day_id: day.id, type: "meal", title: "Lunch", start_time: "05:15", end_time: "05:30" },
    { id: "c", day_id: day.id, type: "activity", title: "Walk", start_time: "05:30", end_time: "06:00" },
    { id: "d", day_id: day.id, type: "activity", title: "Late", start_time: "23:55", end_time: "00:00" },
  ] as ItemInput[];
  render(<TripCalendar days={[day]} items={items} onOpenItem={vi.fn()} />);
  const museum = screen.getByRole("button", { name: /Museum/ });
  const lunch = screen.getByRole("button", { name: /Lunch/ });
  const walk = screen.getByRole("button", { name: /Walk/ });
  const late = screen.getByRole("button", { name: /Late/ });
  expect(museum.style.left).toBe(lunch.style.left);
  expect(lunch.style.left).toBe(walk.style.left);
  expect(museum.style.width).toBe(lunch.style.width);
  expect(museum.style.top).toBe("480px");
  expect(museum.style.height).toBe(lunch.style.height);
  expect(lunch.style.top).toBe("504px");
  expect(lunch.style.height).toBe("22px");
  expect(parseFloat(walk.style.top) - (parseFloat(lunch.style.top) + parseFloat(lunch.style.height))).toBe(2);
  expect(walk.style.top).toBe("528px");
  expect(late.style.top).toBe("2296px");
  expect(late.style.height).toBe("22px");
  expect(museum).toHaveAccessibleName(/05:00.*05:06/);
  expect(museum).toHaveAttribute("title", expect.stringMatching(/Museum.*05:00.*05:06/));
});

test("visually overlapping short events occupy separate lanes without changing their start or displayed times", () => {
  const day = { id: "day-0", date: "2026-10-01" } as DayInput;
  const items = [
    { id: "a", day_id: day.id, type: "transfer", title: "Transfer", start_time: "09:30", end_time: "09:36" },
    { id: "b", day_id: day.id, type: "activity", title: "Walk", start_time: "09:40", end_time: "10:00" },
  ] as ItemInput[];
  render(<TripCalendar days={[day]} items={items} onOpenItem={vi.fn()} />);
  const transfer = screen.getByRole("button", { name: /Transfer/ });
  const walk = screen.getByRole("button", { name: /Walk/ });
  expect(transfer.style.top).toBe("912px");
  expect(walk.style.top).toBe("928px");
  expect(transfer.style.height).toBe("22px");
  expect(transfer.style.left).not.toBe(walk.style.left);
  expect(transfer).toHaveAccessibleName(/09:30.*09:36/);
  expect(transfer).toHaveTextContent(/Transfer.*09:30.*09:36/);
});

test("genuinely overlapping short events use separate lanes", () => {
  const day = { id: "day-0", date: "2026-10-01" } as DayInput;
  const items = [
    { id: "a", day_id: day.id, type: "activity", title: "Museum", start_time: "05:00", end_time: "05:06" },
    { id: "b", day_id: day.id, type: "meal", title: "Lunch", start_time: "05:05", end_time: "05:15" },
  ] as ItemInput[];
  render(<TripCalendar days={[day]} items={items} onOpenItem={vi.fn()} />);
  expect(screen.getByRole("button", { name: /Museum/ }).style.left).not.toBe(screen.getByRole("button", { name: /Lunch/ }).style.left);
});


test("airport blocks and short events retain a visible gap without changing start times", () => {
  const day = { id: "day-0", date: "2026-10-01" } as DayInput;
  const items = [
    { id: "flight", day_id: day.id, type: "flight", title: "Flight", start_time: "05:15", end_time: "06:00", airport_before_minutes: 15, airport_after_minutes: 0 },
    { id: "brief", day_id: day.id, type: "activity", title: "Brief", start_time: "06:00", end_time: "06:01" },
  ] as ItemInput[];
  render(<TripCalendar days={[day]} items={items} onOpenItem={vi.fn()} />);
  const airport = screen.getByRole("button", { name: /Flight.*05:00.*05:15/ });
  const flight = screen.getByRole("button", { name: /Flight.*05:15.*06:00/ });
  const brief = screen.getByRole("button", { name: /Brief/ });
  expect(airport.style.top).toBe("480px");
  expect(parseFloat(flight.style.top) - (parseFloat(airport.style.top) + parseFloat(airport.style.height))).toBe(2);
  expect(parseFloat(brief.style.height)).toBeGreaterThan(0);
  expect(brief).toHaveAttribute("title", expect.stringMatching(/Brief.*06:00.*06:01/));
});


test("stage timeline follows calendar minutes and keeps hidden stages accessible", () => {
  let resize: ResizeObserverCallback = () => {};
  class Observer { constructor(private callback: ResizeObserverCallback) {} observe(element: Element) { if (element.classList.contains("trip-calendar-stage-content")) resize = this.callback; } disconnect() {} }
  vi.stubGlobal("ResizeObserver", Observer);
  try {
    const day = { id: "day", date: "2026-10-01" } as DayInput;
    const stages = [{ id: "a", title: "Start", start_time: "09:00", notes: "private" }, { id: "b", title: "Visit", start_time: "10:00" }, { id: "c", title: "Lunch", start_time: "11:00" }];
    const item = { id: "event", day_id: day.id, type: "activity", title: "Route", start_time: "09:00", end_time: "12:00", stages } as ItemInput;
    const open = vi.fn();
    render(<TripCalendar days={[day]} items={[item]} onOpenItem={open} />);
    const card = screen.getByRole("button", { name: /Route/ });
    act(() => resize([{ target: document.querySelector(".trip-calendar-stage-content"), contentRect: { width: 200, height: 286 } } as ResizeObserverEntry], {} as ResizeObserver));
    expect(within(card).queryByText("Start")).toBeNull();
    expect(within(card).getByText("Visit").parentElement).toHaveStyle({ top: "96px" });
    expect(within(card).getByText("Lunch").parentElement).toHaveStyle({ top: "192px" });
    expect(card).not.toHaveTextContent("private");
    act(() => resize([{ target: document.querySelector(".trip-calendar-stage-content"), contentRect: { width: 60, height: 286 } } as ResizeObserverEntry], {} as ResizeObserver));
    expect(card).toHaveTextContent("+2");
    fireEvent.click(card);
    expect(open).toHaveBeenCalledWith("event");
  } finally { vi.unstubAllGlobals(); }
});

test.each([[1, "\u044d\u0442\u0430\u043f"], [2, "\u044d\u0442\u0430\u043f\u0430"], [11, "\u044d\u0442\u0430\u043f\u043e\u0432"], [21, "\u044d\u0442\u0430\u043f"]])("stage count uses Russian plural form for %i", (count, word) => {
  const day = { id: "day", date: "2026-10-01" } as DayInput;
  const stages = Array.from({ length: count }, (_, index) => ({ id: String(index), title: `Stage ${index}`, start_time: null, end_time: null, notes: "" }));
  const item = { id: "event", day_id: day.id, type: "activity", title: "Route", start_time: "09:00", end_time: "10:00", stages } as ItemInput;
  let resize: ResizeObserverCallback = () => {};
  class Observer { constructor(private callback: ResizeObserverCallback) {} observe(element: Element) { if (element.classList.contains("trip-calendar-stage-content")) resize = this.callback; } disconnect() {} }
  vi.stubGlobal("ResizeObserver", Observer);
  try {
    render(<TripCalendar days={[day]} items={[item]} onOpenItem={vi.fn()} />);
    act(() => resize([{ target: document.querySelector(".trip-calendar-stage-content"), contentRect: { width: 200, height: 30 } } as ResizeObserverEntry], {} as ResizeObserver));
    expect(screen.getByRole("button", { name: /Route/ })).toHaveTextContent(`+${count} ${word}`);
  } finally { vi.unstubAllGlobals(); }
});

test("dragging a staged event preserves the calendar gesture", () => {
  const day = { id: "day", date: "2026-10-01" } as DayInput;
  const item = { id: "event", day_id: day.id, type: "activity", title: "Route", start_time: "09:00", end_time: "10:00", stages: [{ id: "stage", title: "Visit", start_time: null, end_time: null, notes: "" }] } as ItemInput;
  const move = vi.fn(), open = vi.fn();
  render(<TripCalendar days={[day]} items={[item]} onOpenItem={open} onMoveItem={move} />);
  positionDays();
  const card = screen.getByRole("button", { name: /Route/ });
  fireEvent.pointerDown(card, { pointerId: 3, pointerType: "mouse", button: 0, clientX: 100, clientY: 100 + 9 * 96 });
  fireEvent.pointerMove(card, { pointerId: 3, pointerType: "mouse", clientX: 100, clientY: 100 + 10 * 96 });
  fireEvent.pointerUp(card, { pointerId: 3, pointerType: "mouse", clientX: 100, clientY: 100 + 10 * 96 });
  fireEvent.click(card);
  expect(move).toHaveBeenCalledWith("event", "day", "10:00", "11:00", null);
  expect(open).not.toHaveBeenCalled();
});


test("a two-line stage event title leaves room for the remaining stages indicator", () => {
  let resize: ResizeObserverCallback = () => {};
  class Observer { constructor(private callback: ResizeObserverCallback) {} observe(element: Element) { if (element.classList.contains("trip-calendar-stage-content")) resize = this.callback; } disconnect() {} }
  vi.stubGlobal("ResizeObserver", Observer);
  const measure = vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) { return this.classList.contains("trip-calendar-stage-measure") ? 250 : 0; });
  const bounds = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return new DOMRect(0, 0, 0, this.classList.contains("trip-calendar-stage-measure") ? 20 : 0);
  });
  try {
    const day = { id: "day", date: "2026-10-01" } as DayInput;
    const stages = Array.from({ length: 5 }, (_, index) => ({ id: String(index), title: `Stage ${index + 1}`, start_time: null, end_time: null, notes: "" }));
    const item = { id: "event", day_id: day.id, type: "activity", title: "A long event title", start_time: "09:00", end_time: "10:00", stages } as ItemInput;
    render(<TripCalendar days={[day]} items={[item]} onOpenItem={vi.fn()} />);
    act(() => resize([{ target: document.querySelector(".trip-calendar-stage-content"), contentRect: { width: 90, height: 96 } } as ResizeObserverEntry], {} as ResizeObserver));
    const card = screen.getByRole("button", { name: /A long event title/ });
    expect(card.querySelector(".trip-calendar-stage-header")).toHaveClass("trip-calendar-stage-header--two");
    expect(card.querySelector(".trip-calendar-stage-header")).toHaveStyle({ height: "40px" });
    expect(within(card).getByText("Stage 1")).toBeVisible();
    expect(card).toHaveTextContent("+4 \u044d\u0442\u0430\u043f\u0430");
  } finally { bounds.mockRestore(); measure.mockRestore(); vi.unstubAllGlobals(); }
});

test("early stage remains visible when the first stage coincides with its event", () => {
  let resize: ResizeObserverCallback = () => {};
  class Observer { constructor(private callback: ResizeObserverCallback) {} observe(element: Element) { if (element.classList.contains("trip-calendar-stage-content")) resize = this.callback; } disconnect() {} }
  vi.stubGlobal("ResizeObserver", Observer);
  try {
    const day = { id: "day", date: "2026-10-01" } as DayInput;
    const stages = ["13:15", "13:30", "14:30"].map((start_time, index) => ({ id: String(index), title: `Stop ${index}`, start_time, notes: "" }));
    const item = { id: "event", day_id: day.id, type: "activity", title: "Route", start_time: "13:15", end_time: "15:00", stages } as ItemInput;
    render(<TripCalendar days={[day]} items={[item]} onOpenItem={vi.fn()} />);
    act(() => resize([{ target: document.querySelector(".trip-calendar-stage-content"), contentRect: { width: 200, height: 168 } } as ResizeObserverEntry], {} as ResizeObserver));
    const card = screen.getByRole("button", { name: /Route/ });
    expect(within(card).queryByText("Stop 0")).toBeNull();
    expect(within(card).getByText("Stop 1")).toBeVisible();
    expect(within(card).getByText("Stop 2")).toBeVisible();
    expect(card).toHaveTextContent("2 этапа");
  } finally { vi.unstubAllGlobals(); }
});

test("stage text is bounded by the next marker and collisions remain counted", () => {
  let resize: ResizeObserverCallback = () => {};
  class Observer { constructor(private callback: ResizeObserverCallback) {} observe(element: Element) { if (element.classList.contains("trip-calendar-stage-content")) resize = this.callback; } disconnect() {} }
  vi.stubGlobal("ResizeObserver", Observer);
  try {
    const day = { id: "day", date: "2026-10-01" } as DayInput;
    const stages = [
      { id: "a", title: "Long first stage", start_time: "09:30", notes: "" },
      { id: "b", title: "Second stage", start_time: "09:45", notes: "" },
      { id: "c", title: "Colliding stage", start_time: "09:45", notes: "" },
      { id: "d", title: "Untimed stage", start_time: null, notes: "" },
    ];
    const item = { id: "event", day_id: day.id, type: "activity", title: "Route", start_time: "09:00", end_time: "12:00", stages } as ItemInput;
    render(<TripCalendar days={[day]} items={[item]} onOpenItem={vi.fn()} />);
    act(() => resize([{ target: document.querySelector(".trip-calendar-stage-content"), contentRect: { width: 200, height: 286 } } as ResizeObserverEntry], {} as ResizeObserver));
    const card = screen.getByRole("button", { name: /Route/ });
    expect(within(card).getByText("Long first stage").parentElement).toHaveStyle({ top: "48px", height: "24px" });
    expect(within(card).getByText("Long first stage")).toHaveStyle({ WebkitLineClamp: "1" });
    expect(within(card).getByText("Second stage")).toBeVisible();
    expect(within(card).queryByText("Colliding stage")).toBeNull();
    expect(within(card).getByText("Untimed stage")).toBeVisible();
    expect(card).toHaveTextContent("+1 этап");
  } finally { vi.unstubAllGlobals(); }
});

test("a lone stage at event start is omitted without a zero counter", () => {
  const day = { id: "day", date: "2026-10-01" } as DayInput;
  const item = { id: "event", day_id: day.id, type: "activity", title: "Route", start_time: "09:00:10.123456", end_time: "10:00", stages: [{ id: "a", title: "Start", start_time: "09:00:10.123456", notes: "" }] } as ItemInput;
  render(<TripCalendar days={[day]} items={[item]} onOpenItem={vi.fn()} />);
  const card = screen.getByRole("button", { name: /Route/ });
  expect(card).not.toHaveTextContent("+0");
  expect(card).not.toHaveTextContent("0 этапов");
  expect(card).not.toHaveTextContent("Start");
});

test("a late stage fits without reserving space for a nonexistent hidden counter", () => {
  let resize: ResizeObserverCallback = () => {};
  class Observer { constructor(private callback: ResizeObserverCallback) {} observe(element: Element) { if (element.classList.contains("trip-calendar-stage-content")) resize = this.callback; } disconnect() {} }
  vi.stubGlobal("ResizeObserver", Observer);
  try {
    const day = { id: "day", date: "2026-10-01" } as DayInput;
    const item = { id: "event", day_id: day.id, type: "activity", title: "Route", start_time: "09:00", end_time: "10:00", stages: [{ id: "a", title: "Late", start_time: "09:45:00.000000", notes: "" }] } as ItemInput;
    render(<TripCalendar days={[day]} items={[item]} onOpenItem={vi.fn()} />);
    act(() => resize([{ target: document.querySelector(".trip-calendar-stage-content"), contentRect: { width: 200, height: 94 } } as ResizeObserverEntry], {} as ResizeObserver));
    expect(screen.getByText("Late")).toBeVisible();
    expect(screen.getByText("Late").parentElement).toHaveStyle({ top: "72px", height: "22px" });
  } finally { vi.unstubAllGlobals(); }
});


test("workspace starts with seven days at both tablet widths without changing prototype responsiveness", () => {
  let resize: ResizeObserverCallback = () => {};
  class Observer { constructor(callback: ResizeObserverCallback) { resize = callback; } observe() {} disconnect() {} }
  vi.stubGlobal("ResizeObserver", Observer);
  const key = "calendar-test:tablet-week";
  localStorage.removeItem(key);
  try {
    const days = Array.from({ length: 8 }, (_, index) => emptyDay(`2028-05-0${index + 1}`));
    const view = render(<TripCalendar days={days} items={[]} onOpenItem={vi.fn()} preferenceKey={key} />);
    for (const width of [820, 1180]) {
      act(() => resize([{ contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver));
      expect(view.container.querySelectorAll(".trip-calendar-day")).toHaveLength(7);
    }
    expect(view.container.querySelector(".trip-calendar-scroll")).toHaveStyle({ overflowX: "auto" });
  } finally { localStorage.removeItem(key); vi.unstubAllGlobals(); }
});


test("workspace add event opens a real creation interval on the selected day", async () => {
  const days = [emptyDay("2028-05-01"), emptyDay("2028-05-02")];
  const create = vi.fn();
  render(<TripCalendar days={days} items={[]} onOpenItem={vi.fn()} onCreateRange={create}
    selectedDayId={days[1].id} preferenceKey="calendar-test:add" />);
  await userEvent.click(screen.getByRole("button", { name: "Добавить событие" }));
  expect(create).toHaveBeenCalledWith(days[1].id, "09:00", "10:00");
});


test("workspace uses compact hour rows without changing the shared calendar reference", () => {
  const day = emptyDay("2028-05-01");
  const key = "calendar-test:compact-hours";
  const props = { days: [day], items: [], onOpenItem: vi.fn() };
  const product = render(<TripCalendar {...props} preferenceKey={key} />);
  expect(product.container.querySelector(".trip-calendar-day")).toHaveStyle({ height: "1296px" });
  product.unmount();
  const reference = render(<TripCalendar {...props} compact />);
  expect(reference.container.querySelector(".trip-calendar-day")).toHaveStyle({ height: "1536px" });
});


test("compact workspace positions and snaps mouse and touch gestures to their actual times", () => {
  vi.useFakeTimers();
  const days = ["2026-10-01", "2026-10-02"].map((date, index) => ({ id: `day-${index}`, date })) as DayInput[];
  const item = { id: "event", day_id: "day-0", end_day_id: null, type: "activity", title: "Прогулка", start_time: "09:00", end_time: "10:00" } as ItemInput;
  const create = vi.fn(), move = vi.fn();
  render(<TripCalendar days={days} items={[item]} onOpenItem={vi.fn()} onMoveItem={move} onCreateRange={create} preferenceKey="calendar-test:snap" />);
  positionDays();
  const card = screen.getByRole("button", { name: /Открыть занятие Прогулка/ });
  expect(card).toHaveStyle({ top: "486px", height: "52px" });
  fireEvent.pointerDown(card, { pointerId: 3, pointerType: "mouse", button: 0, clientX: 100, clientY: 100 + 9 * 54 + 5 });
  fireEvent.pointerMove(card, { pointerId: 3, pointerType: "mouse", clientX: 350, clientY: 100 + 11 * 54 + 5 });
  fireEvent.pointerUp(card, { pointerId: 3, pointerType: "mouse", clientX: 350, clientY: 100 + 11 * 54 + 5 });
  expect(move).toHaveBeenCalledWith("event", "day-1", "11:00", "12:00", null);
  fireEvent.click(screen.getByLabelText("Настройки календаря"));
  const cell = document.querySelector<HTMLElement>(".trip-calendar-day")!;
  fireEvent.pointerDown(cell, { pointerId: 6, pointerType: "touch", button: 0, clientX: 100, clientY: 100 + 12 * 54 });
  act(() => vi.advanceTimersByTime(400));
  fireEvent.pointerMove(cell, { pointerId: 6, pointerType: "touch", clientX: 100, clientY: 100 + 13 * 54 });
  fireEvent.pointerUp(cell, { pointerId: 6, pointerType: "touch", clientX: 100, clientY: 100 + 13 * 54 });
  expect(create).toHaveBeenCalledWith("day-0", "12:00", "13:15");  vi.useRealTimers();
});


test("workspace packs non-overlapping hotels and keeps overlaps in separate rows", () => {
  const days = ["2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04"].map(emptyDay);
  const hotel = (title: string, start: number, end: number) => ({ ...newItem("hotel", days[start], "RUB", days[start].date), id: title, title, check_in: days[start].date, check_out: days[end].date });
  const { container } = render(<TripCalendar days={days} items={[hotel("A", 0, 1), hotel("B", 1, 3), hotel("C", 0, 2)]} onOpenItem={vi.fn()} preferenceKey="packing-test" />);
  const bars = Array.from(container.querySelectorAll<HTMLElement>(".trip-calendar-hotel-bar"));
  expect(bars.find(bar => bar.textContent?.startsWith("A"))?.style.gridRow).toBe(bars.find(bar => bar.textContent?.startsWith("B"))?.style.gridRow);
  expect(bars.find(bar => bar.textContent?.startsWith("C"))?.style.gridRow).not.toBe(bars.find(bar => bar.textContent?.startsWith("A"))?.style.gridRow);
});


test("date jump stays separate from selecting a day heading", () => {
  const days = [emptyDay("2026-10-01"), emptyDay("2026-10-02")];
  const select = vi.fn(), jump = vi.fn();
  const { container } = render(<TripCalendar days={days} items={[]} onOpenItem={vi.fn()} onSelectDate={select} onJumpToDate={jump} preferenceKey="date-jump-test" />);
  fireEvent.click(screen.getByLabelText("\u041d\u0430\u0441\u0442\u0440\u043e\u0439\u043a\u0438 \u043a\u0430\u043b\u0435\u043d\u0434\u0430\u0440\u044f"));
  fireEvent.change(screen.getByLabelText("\u041f\u0435\u0440\u0435\u0439\u0442\u0438 \u043a \u0434\u0430\u0442\u0435"), { target: { value: days[1].date } });
  expect(jump).toHaveBeenCalledWith(days[1].id);
  expect(select).not.toHaveBeenCalled();
  fireEvent.click(container.querySelector<HTMLButtonElement>(".trip-calendar-day-heading")!);
  expect(select).toHaveBeenCalledWith(days[1].id);
});
