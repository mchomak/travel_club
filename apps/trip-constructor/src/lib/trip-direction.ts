import type { TripInput } from "./contracts";
import { countries } from "./countries";
import { itemEndDate, localMinute } from "./transport-schedule";

const countryNames = new Map(countries.map(({ key, label }) => [key, label]));

function countryLabel(country?: string | null): string {
  const value = country?.trim() ?? "";
  return countryNames.get(value.toUpperCase()) ?? value;
}

function stopLabel(...parts: (string | undefined)[]): string {
  return [...new Set(parts.map(part => part?.trim()).filter(Boolean))].join(", ");
}

const normalizedLabel = (label: string) => label.toLocaleLowerCase("ru");

export function tripDirection(trip: Pick<TripInput, "start_date" | "end_date" | "days" | "items">): string {
  const days = trip.days.filter(day => day.date >= trip.start_date && day.date <= trip.end_date)
    .sort((a, b) => a.date.localeCompare(b.date));
  const dates = new Map(days.map(day => [day.id, day.date]));
  const stopsByDate = new Map<string, { label: string; minute: number; position: number }[]>(
    days.map(day => [day.date, []]),
  );

  function addStop(date: string | null | undefined, time: string | null | undefined, position: number, label: string) {
    const stops = date ? stopsByDate.get(date) : undefined;
    if (stops && label) stops.push({ label, minute: localMinute(time) ?? 1440, position });
  }

  for (const item of trip.items) {
    if (item.auto_transfer) continue;
    const date = item.day_id ? dates.get(item.day_id) : undefined;
    if (item.type === "flight" || item.type === "train_bus" || item.type === "transfer") {
      addStop(date, item.start_time, item.position, stopLabel(
        item.departure_city?.trim() || item.map_place?.name.trim() || item.departure_label,
        countryLabel(item.departure_country_code ?? item.map_place?.country_code),
      ));
      addStop(itemEndDate(days, item), item.end_time, item.position, stopLabel(
        item.arrival_city?.trim() || item.map_end_place?.name.trim() || item.arrival_label,
        countryLabel(item.arrival_country_code ?? item.map_end_place?.country_code),
      ));
    } else {
      const hotel = item.type === "hotel";
      addStop(hotel ? item.check_in ?? date : date, hotel ? item.check_in_time : item.start_time, item.position,
        stopLabel(item.map_place?.name.trim() || item.location, countryLabel(item.map_place?.country_code)));
    }
  }

  const route = days.flatMap(day => {
    const country = countryLabel(day.country);
    const dailyLabel = stopLabel(day.place, day.city, country);
    const first = stopLabel(day.map_start?.name, countryLabel(day.map_start?.country_code));
    const last = stopLabel(day.map_end?.name, countryLabel(day.map_end?.country_code));
    const scheduled = (stopsByDate.get(day.date) ?? [])
      .sort((a, b) => a.minute - b.minute || a.position - b.position).map(stop => stop.label);
    const known = [first, ...scheduled, last].filter(Boolean);
    if (!known.length) return dailyLabel;
    if (!day.place.trim() && !day.city.trim()) return known;
    const dayKey = normalizedLabel(dailyLabel);
    const alreadyRepresented = known.some(stop => {
      const stopKey = normalizedLabel(stop);
      return stopKey === dayKey || (!country && stopKey.startsWith(`${dayKey}, `));
    });
    if (alreadyRepresented) return known;
    return [first, dailyLabel, ...scheduled, last];
  }).filter(Boolean);
  return route.filter((stop, index) => index === 0 || normalizedLabel(stop) !== normalizedLabel(route[index - 1])).join(" → ");
}
