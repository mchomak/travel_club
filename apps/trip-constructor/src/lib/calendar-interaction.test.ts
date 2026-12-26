import { expect, test } from "vitest";
import { moveEvent, moveHotel, resizeEvent, selectionRange } from "./calendar-interaction";

const days = ["2026-10-01", "2026-10-02", "2026-10-03"].map((date, index) => ({ id: `day-${index}`, date }));

test("selection snaps to quarter hours and a tap creates one hour", () => {
  expect(selectionRange(9 * 60 + 8, 10 * 60 + 2, true)).toEqual({ start: "09:00", end: "10:15" });
  expect(selectionRange(9 * 60 + 8, 9 * 60 + 8, false)).toEqual({ start: "09:00", end: "10:00" });
  expect(selectionRange(1438, 1438, false)).toEqual({ start: "22:45", end: "23:45" });
  expect(selectionRange(1438, 1438, true)).toEqual({ start: "23:45", end: "23:59" });
  expect(selectionRange(23 * 60 + 30, 1438, true)).toEqual({ start: "23:30", end: "23:59" });
});

test("duration resize snaps to 15 minutes, enforces a minimum and supports midnight", () => {
  const item = { start_time: "23:00", end_time: "23:30" };
  expect(resizeEvent(item, 23 * 60 + 52)).toEqual({ start: "23:00", end: "23:45", crossesMidnight: false });
  expect(resizeEvent(item, 23 * 60 + 7)).toEqual({ start: "23:00", end: "23:15", crossesMidnight: false });
  expect(resizeEvent(item, 1440)).toEqual({ start: "23:00", end: "00:00", crossesMidnight: true });
  expect(resizeEvent({ start_time: "23:50:30", end_time: "23:59" }, 1430))
    .toEqual({ start: "23:50:30", end: "00:00", crossesMidnight: true });
});

test("moving an overnight event preserves duration and rejects a trip overrun", () => {
  const item = { day_id: "day-0", end_day_id: "day-1", start_time: "22:00", end_time: "01:00" };
  expect(moveEvent(item, days, "day-1", 21 * 60)).toEqual({ dayId: "day-1", endDayId: "day-2", start: "21:00", end: "00:00" });
  expect(moveEvent(item, days, "day-2", 21 * 60)).toBeNull();
  expect(moveEvent(item, days, "day-0", -15)).toBeNull();
  expect(moveEvent(item, days, "day-0", 1440)).toBeNull();
});

test("moving a westbound flight preserves its five real hours and local arrival offset", () => {
  const item = { day_id: "day-0", end_day_id: null, start_time: "12:00", end_time: "10:00",
    departure_utc_offset_minutes: 180, arrival_utc_offset_minutes: -240 };
  expect(moveEvent(item, days, "day-1", 23 * 60)).toEqual({ dayId: "day-1", endDayId: null, start: "23:00", end: "21:00" });
  expect(moveEvent(item, days, "day-1", 60)).toEqual({ dayId: "day-1", endDayId: "day-0", start: "01:00", end: "23:00" });
});

test("moving a saved event accepts the backend time format with seconds", () => {
  const item = { day_id: "day-0", end_day_id: null, start_time: "01:00:00", end_time: "02:00:00" };
  expect(moveEvent(item, days, "day-0", 3 * 60)).toEqual({ dayId: "day-0", endDayId: null, start: "03:00", end: "04:00" });
});

test("hotel movement preserves nights and allows checkout after the last trip day", () => {
  expect(moveHotel({ check_in: "2026-10-01", check_out: "2026-10-03" }, days, "day-1")).toEqual({ dayId: "day-1", checkIn: "2026-10-02", checkOut: "2026-10-04" });
  expect(moveHotel({ check_in: "2026-10-01", check_out: "2026-10-03" }, days, "day-2")).toBeNull();
});

test("moving an event with fractional seconds is rejected to preserve its stored times", () => {
  const item = { day_id: "day-0", end_day_id: null, start_time: "01:00:10.123456", end_time: "02:00:15.123456" };
  expect(moveEvent(item, days, "day-0", 180)).toBeNull();
  expect(item.start_time).toBe("01:00:10.123456");
  expect(item.end_time).toBe("02:00:15.123456");
});
