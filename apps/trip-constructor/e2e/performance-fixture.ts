import type { ItemType, TripDocument } from "../src/lib/contracts";
import { newItem } from "../src/lib/trip-ui";
import { tripInput } from "../src/lib/trips";

/** Synthetic data only. Create the 30-day shell through the guarded API first. */
export function performanceTrip(document: TripDocument) {
  const trip = tripInput(document);
  if (trip.days.length !== 30) throw new Error(`Expected 30 days, got ${trip.days.length}`);
  trip.rates = [{ currency: "USD", rate: "90" }, { currency: "EUR", rate: "100" }];
  trip.internal_note = "Synthetic performance trip";
  trip.days = trip.days.map((day, i) => ({ ...day, city: `Synthetic city ${i + 1}`, internal_note: `Synthetic day note ${i + 1}` }));
  const types: ItemType[] = ["flight", "hotel", "excursion", "activity", "transfer", "meal", "other", "rental", "insurance", "train_bus"];
  trip.items = trip.days.flatMap((day, d) => types.map((type, i) => ({
    ...newItem(type, day, ["RUB", "USD", "EUR"][(d + i) % 3], trip.start_date),
    position: i, title: `Synthetic event ${d * 10 + i + 1}`, internal_note: `Synthetic note ${d * 10 + i + 1}`,
    unit_price: String(100 + d * 10 + i), price_pending: i === 6, included: i !== 6,
    start_time: type === "flight" ? (d < 29 ? "23:00" : "10:00") : null, end_time: type === "flight" ? (d < 29 ? "01:00" : "12:00") : null,
    end_day_id: type === "flight" && d < 29 ? trip.days[d + 1].id : null,
    stages: type === "excursion" ? [{ id: crypto.randomUUID(), title: `Synthetic stage ${d + 1}`, start_time: null, end_time: null, notes: "Synthetic stage note" }] : [],
    map_place: { name: `Synthetic place ${d + 1}-${i + 1}`, address: "Synthetic address", latitude: 31.23 + d * 0.001, longitude: 121.47 + i * 0.001, provider: "manual" as const },
  })));
  return trip;
}
