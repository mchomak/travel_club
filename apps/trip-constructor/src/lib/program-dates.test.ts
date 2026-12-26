import { describe, expect, it } from "vitest";
import { calculateTrip } from "./pricing";
import { changeProgramRange, programShiftDays, shiftProgram } from "./program-dates";
import { emptyDay, newItem, newTrip } from "./trip-ui";

const dates = ["2028-02-28", "2028-02-29", "2028-03-01"];
function itinerary() {
  const days = dates.map(emptyDay);
  return {
    ...newTrip(), start_date: dates[0], end_date: dates[2], days, rates: [],
    items: [
      { ...newItem("other", days[0], "RUB", dates[0]), start_time: "23:30", end_time: "01:00",
        end_day_id: days[1].id, unit_price: "25" },
      { ...newItem("hotel", days[0], "RUB", dates[0]), check_in: dates[0], check_out: dates[2], unit_price: "100" },
    ],
  };
}

describe("program dates", () => {
  it("moves a leap-day itinerary through New Year and keeps its identity, nights and local hours", () => {
    const original = itinerary();
    const shifted = shiftProgram(original, "2028-12-31");
    expect(shifted.days.map(day => day.date)).toEqual(["2028-12-31", "2029-01-01", "2029-01-02"]);
    expect(shifted.days.map(day => day.id)).toEqual(original.days.map(day => day.id));
    expect(shifted.items[0]).toEqual(original.items[0]);
    expect(shifted.items[1]).toMatchObject({ check_in: "2028-12-31", check_out: "2029-01-02" });
    expect(calculateTrip(shifted).cost_total).toBe(calculateTrip(original).cost_total);
    expect(programShiftDays(original, shifted)).toBe(307);
    expect(programShiftDays(shifted, original)).toBe(-307);
  });

  it("identifies overnight items and stays affected by a range change", () => {
    const original = itinerary();
    const range = changeProgramRange(original, dates[0], dates[0]);
    expect(range.removedDays.map(day => day.date)).toEqual(dates.slice(1));
    expect(range.removedItems.map(item => item.id)).toEqual(original.items.map(item => item.id));
    expect(range.next.days).toEqual(original.days.slice(0, 1));
    expect(range.next.items).toEqual([]);
    expect(programShiftDays(original, range.next)).toBeUndefined();
  });

  it("lists a shortened stay even when it is priced per person per day", () => {
    const original = itinerary();
    const stay = { ...original.items[1], calculation_mode: "per_person_per_day" as const, duration_days: 2 };
    const range = changeProgramRange({ ...original, items: [stay] }, dates[0], dates[0]);
    expect(range.removedItems).toEqual([stay]);
    expect(range.next.items).toEqual([]);
  });
});
