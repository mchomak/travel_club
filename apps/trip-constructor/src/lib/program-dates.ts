import type { TripInput } from "./contracts";
import { dateList } from "./pricing";
import { emptyDay } from "./trip-ui";

const dayMs = 86_400_000;
const dateValue = (date: string) => Date.parse(`${date}T00:00:00Z`);
const difference = (from: string, to: string) => (dateValue(to) - dateValue(from)) / dayMs;
function shiftDate(date: string, days: number): string {
  const value = new Date(dateValue(date) + days * dayMs);
  if (!Number.isFinite(value.getTime()) || value.getUTCFullYear() < 1 || value.getUTCFullYear() > 9999) {
    throw new Error("Дата переноса вне допустимого диапазона");
  }
  return value.toISOString().slice(0, 10);
}

export function shiftedProgramEnd(trip: TripInput, start: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) throw new Error("Укажите дату начала");
  return shiftDate(trip.end_date, difference(trip.start_date, start));
}

export function shiftProgram(trip: TripInput, start: string): TripInput {
  const offset = difference(trip.start_date, start);
  const shift = (date: string) => shiftDate(date, offset);
  return {
    ...trip,
    start_date: start,
    end_date: shiftedProgramEnd(trip, start),
    days: trip.days.map(day => ({ ...day, date: shift(day.date) })),
    items: trip.items.map(item => ({
      ...item,
      check_in: item.check_in && shift(item.check_in),
      check_out: item.check_out && shift(item.check_out),
    })),
  };
}

/** Identifies one uniform move relative to the acknowledged revision, even after offline edits or undo. */
export function programShiftDays(base: TripInput, draft: TripInput): number | undefined {
  const dates = new Map(base.days.map(day => [day.id, day.date]));
  const offsets = new Set(draft.days.flatMap(day => {
    const original = dates.get(day.id);
    return original ? [difference(original, day.date)] : [];
  }));
  const [offset] = offsets;
  return offsets.size === 1 && Number.isInteger(offset) && offset !== 0 ? offset : undefined;
}

export function programRangeImpact(trip: TripInput, start: string, end: string) {
  const inside = (date: string) => date >= start && date <= end;
  const removedDays = trip.days.filter(day => !inside(day.date));
  const removedIds = new Set(removedDays.map(day => day.id));
  const removedItems = trip.items.filter(item =>
    (item.day_id && removedIds.has(item.day_id))
    || (item.end_day_id && removedIds.has(item.end_day_id))
    || ((item.type === "hotel" || item.calculation_mode === "hotel") && item.check_in && item.check_out
      && removedDays.some(day => day.date >= item.check_in! && day.date < item.check_out!)));
  return { removedDays, removedItems };
}

export function changeProgramRange(trip: TripInput, start: string, end: string) {
  const impact = programRangeImpact(trip, start, end);
  const items = new Set(impact.removedItems.map(item => item.id));
  const existing = new Map(trip.days.map(day => [day.date, day]));
  const next: TripInput = {
    ...trip, start_date: start, end_date: end,
    days: dateList(start, end).map(date => existing.get(date) ?? emptyDay(date)),
    items: trip.items.filter(item => !items.has(item.id)),
  };
  return { next, ...impact };
}
